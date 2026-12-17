// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { useMemo } from 'react';
import { PivotIcon } from '../../PivotIcon';
import { useDrawer } from './PivotDrawer';
import { dispatchDrawer } from '../../../stores/pivotDrawerStore';
import { useTableView } from '../../../hooks/useTableView';
import { validateTableModel } from '../../../lib/tableModel/validation';
export function PivotToggle({dashboardId,widgetId,presentation}:{dashboardId:string;widgetId:string;presentation?:boolean}) {
 const state=useDrawer(dashboardId,widgetId);const view=useTableView(dashboardId,widgetId);
 const model=useMemo(()=>validateTableModel(view.definition.analytical).model,[view.definition.analytical]);
 if(presentation) return <button type="button" className="card-action pivot-toggle presentation-toggle" aria-expanded={state.open}
   data-dashboard={dashboardId} data-widget={widgetId} onClick={()=>dispatchDrawer(dashboardId,widgetId,state.open?{kind:'close'}:{kind:'select',section:'presentation'})}>Presentation</button>;
 return <button type="button" className="card-action pivot-toggle" aria-label="Pivot" title="Pivot · Icon by Matt Garbarino, Noun Project · CC BY 3.0 (cropped and recoloured)" aria-expanded={state.open} data-pivot={(model ? model.enabled : (view.definition.analytical === undefined && view.definition.table.pivot?.enabled)) ? 'on' : 'off'} data-dashboard={dashboardId} data-widget={widgetId} onClick={()=>dispatchDrawer(dashboardId,widgetId,{kind:'toggle'})}><PivotIcon/></button>;
}
