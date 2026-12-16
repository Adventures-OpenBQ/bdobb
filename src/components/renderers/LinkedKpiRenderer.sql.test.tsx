// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { act, cleanup, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LinkedKpiRenderer } from './LinkedKpiRenderer';

vi.mock('../../lib/plotly', () => ({}));
beforeEach(() => { vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type Props = ComponentProps<typeof LinkedKpiRenderer>;

function source(values: unknown[], fields = ['total']) {
  const revision = { widgetId: 'sql', input: 1, model: 2, output: 3 };
  const columns = fields.map(id => ({ id, label: 'Portfolio value' }));
  const data = { revision, columns, resultRevision: 2, outputRevision: 3,
    rows: values.map(total => ({ values: { total } })) };
  const chartData = vi.fn(async () => data);
  const view = { status: values.length ? 'ready' : 'empty', sourceRevision: revision,
    ready: { columns, revision, topLevelCount: values.length } } as Props['view'];
  const executor = { chartData } as unknown as Props['executor'];
  const props = { view, executor, sourceCurrent: true };
  return { props, chartData, data };
}

it('keeps SQL integer precision and clears the value on revocation', async () => {
  const { props } = source([9007199254740993n]);
  const { rerender } = render(<LinkedKpiRenderer {...props}/>);
  expect(await screen.findByText('9007199254740993')).toBeVisible();
  expect(screen.getByText('Portfolio value')).toBeVisible();
  expect(screen.getByText('SQL result')).toBeVisible();
  rerender(<LinkedKpiRenderer {...props} sourceCurrent={false}/>);
  expect(screen.queryByText('9007199254740993')).toBeNull();
});

it.each([
  { values: [], message: /empty/i },
  { values: [null], message: /empty/i },
  { values: ['20'], message: /numeric/i },
  { values: [NaN], message: /numeric/i },
  { values: [Infinity], message: /numeric/i },
  { values: [2, 3], message: /SELECT SUM/i },
  { values: [2], fields: ['total', 'other'], message: /SELECT SUM/i },
])('rejects non-scalar SQL output $values $fields', async ({ values, fields, message }) => {
  const { props } = source(values, fields);
  const { container } = render(<LinkedKpiRenderer {...props}/>);
  expect(await screen.findByText(message)).toBeVisible();
  expect(container.querySelector('.metric-value')).toBeNull();
});

it('ignores a late read after changing the current executor', async () => {
  const old = source([71]);
  let finish!: () => void;
  old.chartData.mockImplementation(() => new Promise(resolve => { finish = () => resolve(old.data); }));
  const { rerender } = render(<LinkedKpiRenderer {...old.props}/>);
  rerender(<LinkedKpiRenderer {...source([0]).props}/>);
  expect(await screen.findByText('0')).toBeVisible();
  await act(async () => finish());
  expect(screen.queryByText('71')).toBeNull();
  expect(screen.getByText('0')).toBeVisible();
});

it('rejects a mismatched output revision even when the source remains authorized', async () => {
  const { props, data } = source([99]);
  data.outputRevision++;
  render(<LinkedKpiRenderer {...props}/>);
  expect(await screen.findByText(/SQL result unavailable/i)).toBeVisible();
  expect(screen.queryByText('99')).toBeNull();
});
