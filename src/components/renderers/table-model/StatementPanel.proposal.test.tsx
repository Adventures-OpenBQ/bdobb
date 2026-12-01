// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { StatementPanel, type StatementPanelProps } from './StatementPanel';
import { proposeStatement } from '../../../lib/statementModel/autoBind';
import { availableLineIds } from '../../../lib/statementModel/availability';
import { statementFixture } from '../../../lib/statementModel/fixtures/load';
import { correctStatementRows, inferYearEnds } from '../../../lib/statementFiscal';
import { stampStatementRows } from '../../../lib/statementSource';
import { createWorkerHandler } from '../../../lib/tableExecution/table.worker';
import { input, revision } from '../../../lib/tableExecution/fixtures';
import type { DefinitionPreview, ExecutionResponse } from '../../../lib/tableExecution/types';
import type { StatementIntent } from '../../../lib/statementModel/types';
import type { Row } from '../../../lib/tableColumns';
import type { WidgetDataset } from '../../../lib/widgetData/types';
afterEach(cleanup);

/** Libre Terminal's annual income rows for these symbols, as a statement card hands them to its table. */
function cardRows(...symbols: string[]): Row[] {
 const merged=symbols.flatMap(s=>stampStatementRows(statementFixture(`libre/${s.toLowerCase()}-yfinance-income-annual`).rows,s,'annual'));
 return correctStatementRows(merged,'annual',inferYearEnds(merged,'annual',symbols),symbols,false,true).rows;
}
const dataset=(rows:Row[]):WidgetDataset=>({...input,columns:[...new Set(rows.flatMap(r=>Object.keys(r)))].map(id=>({id,label:id})),rows:rows.map((values,i)=>({id:`r${i}`,values}))}) as WidgetDataset;
async function preview(candidate:StatementIntent,source:WidgetDataset) {
 const responses:ExecutionResponse[]=[];const handler=createWorkerHandler(r=>responses.push(r));
 await handler({kind:'registerInput',requestId:'i',revision,input:source,inputRevision:revision.input});
 await handler({kind:'previewDefinition',requestId:'p',revision,definition:{table:{},search:'',analytical:candidate}});
 const result=responses.at(-1);if(result?.kind!=='previewDefinition')throw new Error('Preview refused');return result as DefinitionPreview;
}
function props(source:WidgetDataset,extra:Partial<StatementPanelProps>={}):StatementPanelProps{return {raw:undefined,columns:source.columns,readonly:false,contextKey:'current',onPreview:candidate=>preview(candidate,source),onCommit:async()=>false,...extra};}

it('opens a new Statement already bound to a Libre statement card, and it previews and saves untouched',async()=>{
 const source=dataset(cardRows('WMT'));
 let saved:StatementIntent|undefined;
 render(<StatementPanel {...props(source,{onCommit:async candidate=>{saved=candidate;return true;}})}/>);
 expect(screen.getByText('income · 1.1.0')).toBeVisible();
 expect(screen.getByLabelText('Proposal')).toHaveTextContent(/\d+ columns are lines of this statement\. Not mapped: tax_rate_for_calcs\./);
 expect(screen.getByRole('combobox',{name:'Company'})).toHaveValue('symbol');
 expect(screen.getByRole('combobox',{name:'Fiscal year'})).toHaveValue('fiscal_year');
 expect(screen.getByRole('combobox',{name:'Source total_revenue'})).toHaveValue('total_revenue');
 fireEvent.click(screen.getByRole('button',{name:'Calculate preview'}));
 await waitFor(()=>expect(screen.getByRole('button',{name:'Apply Statement model'})).toBeEnabled());
 fireEvent.click(screen.getByRole('button',{name:'Apply Statement model'}));
 await waitFor(()=>expect(saved).toBeDefined());
 expect(saved!.template.version).toBe('1.1.0');
 expect(saved!.bindings.mappings.some(m=>m.sourceFieldId==='total_revenue')).toBe(true);
 expect(Object.hasOwn(saved!,'layout')).toBe(false);
});

it('saves companies side by side when that layout is chosen',async()=>{
 const source=dataset(cardRows('AAPL','WMT'));
 let saved:StatementIntent|undefined;
 render(<StatementPanel {...props(source,{onCommit:async candidate=>{saved=candidate;return true;}})}/>);
 fireEvent.change(screen.getByRole('combobox',{name:'Layout'}),{target:{value:'lines-by-company'}});
 fireEvent.click(screen.getByRole('button',{name:'Calculate preview'}));
 await waitFor(()=>expect(screen.getByRole('button',{name:'Apply Statement model'})).toBeEnabled());
 fireEvent.click(screen.getByRole('button',{name:'Apply Statement model'}));
 await waitFor(()=>expect(saved).toBeDefined());
 expect(saved!.layout).toBe('lines-by-company');
 expect(saved!.page).toBeUndefined();
});

it('says why it proposes nothing for a table that is not a bound statement, and leaves hand authoring as it was',()=>{
 const asReported=dataset(statementFixture('libre/wmt-yfinance-income-annual').rows);
 render(<StatementPanel {...props(asReported)}/>);
 expect(screen.getByText('income · 1.0.0')).toBeVisible();
 expect(screen.getByLabelText('Proposal')).toHaveTextContent(/^Not proposed: The rows carry no fiscal year to bind/);
 expect(screen.queryByRole('button',{name:'Propose from columns'})).toBeNull();
});

it('offers no proposal over a saved Statement',()=>{
 const source=dataset(cardRows('WMT'));
 const saved=proposeStatement(source.columns,cardRows('WMT'));
 if(!('intent' in saved))throw new Error(saved.reason);
 render(<StatementPanel {...props(source,{raw:saved.intent})}/>);
 expect(screen.queryByLabelText('Proposal')).toBeNull();
 expect(screen.queryByRole('button',{name:'Propose from columns'})).toBeNull();
});

it('draws the lines the card has, and folds the rest of the vocabulary behind each section',()=>{
 const source=dataset(cardRows('WMT'));
 const proposed=proposeStatement(source.columns,cardRows('WMT'));
 if(!('intent' in proposed))throw new Error(proposed.reason);
 const {template,bindings}=proposed.intent;
 const mapped=new Set(bindings.mappings.map(m=>m.lineId));
 const section=template.sections.find(s=>s.lineIds.some(id=>!mapped.has(id)&&!template.lines.find(l=>l.id===id)!.formula))!;
 const absent=section.lineIds.map(id=>template.lines.find(l=>l.id===id)!).filter(l=>!mapped.has(l.id)&&!l.formula&&!l.required);
 render(<StatementPanel {...props(source)}/>);
 // One source select per line the compiler would output from a column, not one per line of the template.
 const sourced=template.lines.filter(l=>!l.formula&&availableLineIds(template,bindings).has(l.id));
 expect(sourced.length).toBeLessThan(template.lines.length/2);
 expect(screen.getAllByRole('combobox',{name:/^Source (?!shape$)/})).toHaveLength(sourced.length);
 expect(screen.queryByRole('combobox',{name:`Source ${absent[0].label}`})).toBeNull();
 const region=within(screen.getByRole('region',{name:section.label}));
 const reveal=region.getByRole('button',{name:`Show ${absent.length} unmapped ${absent.length===1?'line':'lines'}`});
 expect(reveal).toHaveAttribute('aria-expanded','false');
 fireEvent.click(reveal);
 expect(region.getByRole('combobox',{name:`Source ${absent[0].label}`})).toHaveValue('');
 fireEvent.click(region.getByRole('button',{name:'Hide unmapped lines'}));
 expect(screen.queryByRole('combobox',{name:`Source ${absent[0].label}`})).toBeNull();
});

it('keeps a line in view after its source is unmapped here',()=>{
 const source=dataset(cardRows('WMT'));
 render(<StatementPanel {...props(source)}/>);
 fireEvent.change(screen.getByRole('combobox',{name:'Source total_revenue'}),{target:{value:''}});
 expect(screen.getByRole('combobox',{name:'Source total_revenue'})).toHaveValue('');
});
