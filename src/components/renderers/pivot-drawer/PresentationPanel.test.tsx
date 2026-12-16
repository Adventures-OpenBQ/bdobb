// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { statementStyle } from '../../../lib/pivotPresentation/policy';
import { PresentationPanel, SavedPresentation, plainPivot } from './PresentationPanel';
it("changes lines independently and folds once", async () => {
  const user = userEvent.setup(), change = vi.fn(), fold = vi.fn()
  render(<PresentationPanel value={statementStyle} plain={{...statementStyle,indent:false}}
    grouped locked={false} onChange={change} onFoldAll={fold}/>)
  await user.selectOptions(screen.getByLabelText("Horizontal lines"),"all")
  expect(change).toHaveBeenCalledWith({...statementStyle,lines:"all"})
  await user.click(screen.getByRole("button",{name:"Collapse all"}))
  expect(fold).toHaveBeenCalledTimes(1)
  expect(fold).toHaveBeenCalledWith(true)
})

it('explains unavailable grouping actions on flat tables and respects locks', () => {
  const props = {value:plainPivot, plain:plainPivot, grouped:false, onChange:vi.fn(), onFoldAll:vi.fn()};
  const {rerender} = render(<PresentationPanel {...props} locked={false}/>);
  expect(screen.getByText(/Add a row group/)).toBeVisible();
  expect(screen.getByLabelText('Indent details')).toBeDisabled();
  expect(screen.getByLabelText('Horizontal lines')).toBeEnabled();
  expect(screen.getByRole('button',{name:'Expand all'})).toBeDisabled();
  rerender(<PresentationPanel {...props} grouped locked/>);
  expect(screen.getByLabelText('Preset')).toBeDisabled();
  expect(screen.getByLabelText('Bold totals')).toBeDisabled();
  expect(screen.getByRole('button',{name:'Collapse all'})).toBeDisabled();
});

it('retains the saved custom style during and after a rejected preset edit', async () => {
  let reject!: () => void;
  const write = vi.fn(() => new Promise<void>((_, fail) => { reject = fail; }));
  render(<SavedPresentation value={{...plainPivot, bold:false}} plain={plainPivot} grouped locked={false}
    onChange={write} onFoldAll={vi.fn()}/>);
  const preset = screen.getByLabelText('Preset');
  expect(preset).toHaveValue('custom');
  await userEvent.selectOptions(preset, 'statement');
  expect(write).toHaveBeenCalledWith(statementStyle);
  expect(preset).toBeDisabled();
  reject();
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
  expect(preset).toBeEnabled();
  expect(preset).toHaveValue('custom');
});

it('keeps explicit Every row with plain-equivalent switches custom until reset', async () => {
  const onChange = vi.fn(), onReset = vi.fn();
  render(<SavedPresentation value={{...plainPivot}} plain={plainPivot} grouped locked={false}
    onChange={onChange} onReset={onReset} onFoldAll={vi.fn()}/>);
  const preset = screen.getByLabelText('Preset');
  expect(preset).toHaveValue('custom');
  await userEvent.selectOptions(preset, 'plain');
  expect(onReset).toHaveBeenCalledOnce();
  expect(onChange).not.toHaveBeenCalled();
});
