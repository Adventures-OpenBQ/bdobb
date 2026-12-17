// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { TableFooterActions } from './TableFooterActions';
import { PivotToggle } from './PivotToggle';
import { PivotFooterStrip } from './PivotFooterStrip';
import { clearDrawerDashboard, getDrawerState, setDismissOnOutside } from '../../../stores/pivotDrawerStore';
afterEach(()=>act(()=>clearDrawerDashboard('footer')));
it('uses one trailing Pivot button to open and close even with outside dismissal disabled', () => {
 const footer = (hidden: boolean) => (
  <TableFooterActions.Provider value={{pivot: <PivotToggle dashboardId="footer" widgetId="card"/>}}>
   <PivotFooterStrip summary="Rows: Region" tableHidden={hidden}>0 selected</PivotFooterStrip>
  </TableFooterActions.Provider>
 );
 const view = render(footer(false));
 const pivot = screen.getByRole('button');
 expect(pivot).toHaveAccessibleName('Pivot');
 expect(pivot.parentElement?.lastElementChild).toBe(pivot);
 fireEvent.click(pivot);
 expect(getDrawerState('footer','card')).toMatchObject({open:true,active:'arrange'});
 act(()=>setDismissOnOutside('footer','card',false));
 view.rerender(footer(true));
 expect(screen.queryByText('0 selected')).toBeNull();
 fireEvent.click(pivot);
 expect(getDrawerState('footer','card')).toMatchObject({open:false,returnFocus:'toolbar'});
});
