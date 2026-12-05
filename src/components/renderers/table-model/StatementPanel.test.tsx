// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { StatementPanel, type StatementPanelProps } from './StatementPanel';
import { fixture } from '../../../lib/statementModel/compileFixtures';
import { createWorkerHandler } from '../../../lib/tableExecution/table.worker';
import { revision } from '../../../lib/tableExecution/fixtures';
import type { DefinitionPreview, ExecutionResponse } from '../../../lib/tableExecution/types';
import type { StatementIntent, StatementTemplate } from '../../../lib/statementModel/types';
afterEach(cleanup);
const {source,statement}=fixture();
async function preview(candidate:StatementIntent, input=source) {
 const responses:ExecutionResponse[]=[];const handler=createWorkerHandler(r=>responses.push(r));
 await handler({kind:'registerInput',requestId:'i',revision,input,inputRevision:revision.input});
 await handler({kind:'previewDefinition',requestId:'p',revision,definition:{table:{},search:'',analytical:candidate}});
 const result=responses.at(-1);if(result?.kind!=='previewDefinition')throw new Error('Preview refused');return result as DefinitionPreview;
}
function props(extra:Partial<StatementPanelProps>={}):StatementPanelProps{return {raw:statement,columns:source.columns,readonly:false,contextKey:'current',onPreview:candidate=>preview(candidate),onCommit:async()=>false,...extra};}
it('applyRequiresBindingsAndShowsMissingNotZero',async()=>{
 render(<StatementPanel {...props({raw:undefined})}/>);
 expect(screen.getByText(/Missing facts are never zero/)).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Calculate preview'}));
 expect(await screen.findByRole('alert')).toHaveTextContent(/binding|field/i);
 expect(screen.getByRole('button',{name:'Apply Statement model'})).toBeDisabled();
});
it('overrideLabelsOrderFormulaVisibility',async()=>{
 let saved:StatementIntent|undefined;
 render(<StatementPanel {...props({onCommit:async candidate=>{saved=candidate;return true;}})}/>);
 fireEvent.change(screen.getByLabelText('Label revenue'),{target:{value:'Sales'}});
 fireEvent.click(screen.getByLabelText('Visible revenue'));
 fireEvent.click(screen.getByRole('button',{name:'Move revenue down'}));
 const formula=structuredClone(statement.template.lines.find((line:typeof statement.template.lines[number])=>line.formula)!.formula!);formula.expression='42';formula.ast={kind:'literal',value:42};
 fireEvent.click(screen.getByText('Stable identity and formula'));
 fireEvent.change(screen.getByLabelText('Formula Calculated gross profit'),{target:{value:JSON.stringify(formula)}});
 fireEvent.click(screen.getByRole('button',{name:'Use formula override'}));
 fireEvent.click(screen.getByRole('button',{name:'Calculate preview'}));
 await waitFor(()=>expect(screen.getByRole('button',{name:'Apply Statement model'})).toBeEnabled());
 fireEvent.click(screen.getByRole('button',{name:'Apply Statement model'}));
 await waitFor(()=>expect(saved).toBeDefined());
 expect(saved!.bindings).toEqual(statement.bindings);expect(Object.values(saved!.overrides.labels)).toContain('Sales');
 expect(saved!.overrides.hiddenIds).toContain(statement.template.lines[0].id);
 expect(saved!.template).toEqual(statement.template);expect(saved!.overrides.formulas[0].ast).toEqual({kind:'literal',value:42});
});
it('coldInvalidSnapshotRemainsRepairable',()=>{
 render(<StatementPanel {...props({raw:{schemaVersion:99,kind:'statement',template:{id:'unknown'}}})}/>);
 expect(screen.getByRole('alert')).toHaveTextContent(/Inspect/);
 expect(screen.queryByRole('button',{name:'Apply Statement model'})).toBeNull();
});
it('sourceFieldDisappearsWithoutRawFallback',async()=>{
 render(<StatementPanel {...props({columns:source.columns.filter(c=>c.id!=='revenue')})}/>);
 fireEvent.click(screen.getByRole('button',{name:'Calculate preview'}));
 expect(await screen.findByRole('alert')).toHaveTextContent('revenue');
 expect(screen.getByRole('button',{name:'Apply Statement model'})).toBeDisabled();
});
it('explicitUpdateRequiresConflictResolution',async()=>{
 const local=structuredClone(statement);const removed=local.template.lines[0].id;local.overrides.labels[removed]='Sales';
 const future=JSON.parse(JSON.stringify(local.template).replaceAll('/1.0.0/','/2.0.0/').replace('"version":"1.0.0"','"version":"2.0.0"')) as StatementTemplate;
 future.lines=future.lines.filter(l=>!l.id.endsWith('/line/revenue'));future.sections.forEach(section=>{section.lineIds=section.lineIds.filter(id=>!id.endsWith('/line/revenue'));});future.lines.forEach(line=>{if(line.formula){line.formula.expression='1';line.formula.ast={kind:'literal',value:1};}});
 render(<StatementPanel {...props({raw:local})}/>);
 fireEvent.click(screen.getByText('Explicit template update'));
 expect(screen.getByText(/Current bundled template version: 1\.1\.0\. This draft uses 1\.0\.0\./)).toBeVisible();
 fireEvent.change(screen.getByLabelText('Supplied template snapshot'),{target:{value:JSON.stringify(future)}});
 fireEvent.click(screen.getByRole('button',{name:'Preview template update'}));
 expect(screen.getByRole('alert')).toHaveTextContent('Resolve every update conflict');
 expect(screen.getByRole('button',{name:'Calculate preview'})).toBeDisabled();
 const resolved=JSON.parse((screen.getByLabelText('Resolved update intent') as HTMLTextAreaElement).value) as StatementIntent;
 delete resolved.overrides.labels[removed];resolved.bindings.mappings=resolved.bindings.mappings.filter(m=>m.lineId!==removed);
 fireEvent.change(screen.getByLabelText('Resolved update intent'),{target:{value:JSON.stringify(resolved)}});
 fireEvent.click(screen.getByRole('button',{name:'Validate conflict resolution'}));
 expect(screen.getByRole('button',{name:'Calculate preview'})).toBeEnabled();
 expect(screen.getByRole('button',{name:'Apply Statement model'})).toBeDisabled();
});
it('failedSaveAndCancelledPreviewRetainDraft',async()=>{
 render(<StatementPanel {...props()}/>);
 fireEvent.change(screen.getByLabelText('Label revenue'),{target:{value:'Retained'}});
 fireEvent.click(screen.getByRole('button',{name:'Calculate preview'}));
 await waitFor(()=>expect(screen.getByRole('button',{name:'Apply Statement model'})).toBeEnabled());
 fireEvent.click(screen.getByRole('button',{name:'Apply Statement model'}));
 expect(await screen.findByRole('alert')).toHaveTextContent(/retained/);
 fireEvent.click(screen.getByRole('button',{name:'Cancel preview'}));
 expect(screen.getByLabelText('Label revenue')).toHaveValue('Retained');
 fireEvent.click(screen.getByRole('button',{name:'Reset all overrides'}));
 expect(screen.getByLabelText('Label revenue')).toHaveValue('revenue');
 expect(screen.getByLabelText('Source revenue')).toHaveValue('revenue');
});
it('resets the line owned formula and editor before preview and save',async()=>{
 let saved:StatementIntent|undefined;render(<StatementPanel {...props({onCommit:async candidate=>{saved=candidate;return true;}})}/>);
 const formula=structuredClone(statement.template.lines.find((line:typeof statement.template.lines[number])=>line.formula)!.formula!);formula.expression='42';formula.ast={kind:'literal',value:42};
 fireEvent.click(screen.getByText('Stable identity and formula'));fireEvent.change(screen.getByLabelText('Formula Calculated gross profit'),{target:{value:JSON.stringify(formula)}});fireEvent.click(screen.getByRole('button',{name:'Use formula override'}));
 const editor=screen.getByLabelText('Formula Calculated gross profit');fireEvent.click(editor.closest('.statement-line')!.querySelector('button:not([aria-label])')!);
 expect(JSON.parse((screen.getByLabelText('Formula Calculated gross profit') as HTMLTextAreaElement).value).ast).not.toEqual(formula.ast);
 fireEvent.click(screen.getByRole('button',{name:'Calculate preview'}));await waitFor(()=>expect(screen.getByRole('button',{name:'Apply Statement model'})).toBeEnabled());fireEvent.click(screen.getByRole('button',{name:'Apply Statement model'}));await waitFor(()=>expect(saved).toBeDefined());
 expect(saved!.overrides.formulas).toEqual([]);expect(saved!.bindings).toEqual(statement.bindings);expect(saved!.template).toEqual(statement.template);
});
it('company choices belong to their binding while same binding paging retains all selected keys',async()=>{
 const {createWorkerHandler}=await import('../../../lib/tableExecution/table.worker');const {categoryAuthoringRecipe}=await import('../../../lib/tableModel/categoryAuthoringRecipe');
 const responses:ExecutionResponse[]=[];const handler=createWorkerHandler(r=>responses.push(r));await handler({kind:'registerInput',requestId:'i',revision,input:{...source,rows:[...source.rows,{...source.rows[0],id:'b',values:{...source.rows[0].values,symbol:'BETA'}}]},inputRevision:revision.input});
 const companies:NonNullable<StatementPanelProps['onCompanies']>=async(field,offset)=>{
  const model={schemaVersion:1 as const,enabled:true,params:{promotePage:false,filters:[]},categories:[{id:'company',name:'Company',sourceFieldId:field,transform:'native' as const}],measures:[],formulas:[],layout:{rows:[],columns:[],values:[]},checklists:[],resultFilters:[],subtotals:{grandTotal:false,groups:false}};
  await handler({kind:'memberDomain',requestId:'m',revision,definition:{table:{},search:'',analytical:model},categoryId:'company',categoryRecipe:categoryAuthoringRecipe(model,'company'),offset,limit:1});return responses.at(-1) as import('../../../lib/tableExecution/types').MemberDomainResult;
 };
 render(<StatementPanel {...props({onCompanies:companies})}/>);fireEvent.click(screen.getByRole('button',{name:'Load company members'}));fireEvent.click(await screen.findByLabelText('ACME'));fireEvent.click(screen.getByRole('button',{name:'More companies'}));fireEvent.click(await screen.findByLabelText('BETA'));
 expect(screen.getByText('2 selected')).toBeVisible();fireEvent.change(screen.getByLabelText('Company'),{target:{value:'period'}});
 expect(screen.queryByLabelText('BETA')).toBeNull();expect(screen.queryByLabelText('ACME')).toBeNull();
});

it('previews nonconflicting default formula and policy changes before durable adoption',async()=>{
 let saved:StatementIntent|undefined;
 const future=JSON.parse(JSON.stringify(statement.template).replaceAll('/1.0.0/','/2.0.0/').replace('"version":"1.0.0"','"version":"2.0.0"')) as StatementTemplate;
 future.lines[0].policy='stock';const formula=future.lines.find(l=>l.formula)!.formula!;formula.expression='42';formula.ast={kind:'literal',value:42};
 render(<StatementPanel {...props({onCommit:async candidate=>{saved=candidate;return true;}})}/>);
 fireEvent.click(screen.getByText('Explicit template update'));
 fireEvent.change(screen.getByLabelText('Supplied template snapshot'),{target:{value:JSON.stringify(future)}});
 fireEvent.click(screen.getByRole('button',{name:'Preview template update'}));
 const comparison=screen.getByRole('region',{name:'Template changes'});
 expect(comparison).toHaveTextContent('Before');expect(comparison).toHaveTextContent('After');
 expect(comparison).toHaveTextContent('flow');expect(comparison).toHaveTextContent('stock');expect(comparison).toHaveTextContent('42');
 expect(saved).toBeUndefined();expect(statement.template.version).toBe('1.0.0');
 fireEvent.click(screen.getByRole('button',{name:'Calculate preview'}));
 await waitFor(()=>expect(screen.getByRole('button',{name:'Apply Statement model'})).toBeEnabled());
 fireEvent.click(screen.getByRole('button',{name:'Apply Statement model'}));await waitFor(()=>expect(saved?.template.version).toBe('2.0.0'));
});
it('edits section visibility and explains inherited hiding without clearing line overrides',async()=>{
 let saved:StatementIntent|undefined;const section=statement.template.sections[0];
 render(<StatementPanel {...props({onCommit:async candidate=>{saved=candidate;return true;}})}/>);
 fireEvent.click(screen.getByLabelText(`Visible section ${section.label}`));
 expect(screen.getByLabelText('Visible revenue')).not.toBeChecked();expect(screen.getByLabelText('Visible revenue')).toBeDisabled();
 expect(screen.getAllByText('Hidden by section').length).toBeGreaterThan(0);
 fireEvent.click(screen.getByRole('button',{name:'Calculate preview'}));await waitFor(()=>expect(screen.getByRole('button',{name:'Apply Statement model'})).toBeEnabled());
 fireEvent.click(screen.getByRole('button',{name:'Apply Statement model'}));await waitFor(()=>expect(saved?.overrides.hiddenIds).toContain(section.id));
});

it('keeps metadata fiscal bindings when switching FQ and back to FY',async()=>{
 const candidate=structuredClone(statement);
 candidate.bindings.fiscal={companyFieldId:'symbol',dateFieldId:'date',metadataKey:'provider'};
 const metadataSource=structuredClone(source);
 metadataSource.provenance.metadata={fiscalContext:{metadata:{provider:{ACME:{source:'fixture',periods:[{kind:'FY',year:2025,start:'2025-01-01',end:'2025-12-31',source:'fixture'},{kind:'FQ',year:2025,quarter:4,start:'2025-10-01',end:'2025-12-31',source:'fixture'}]}}}}};
 let received:StatementIntent|undefined;
 render(<StatementPanel {...props({raw:candidate,onPreview:async next=>{
  received=next;
  const input=structuredClone(metadataSource);
  input.rows[0].values.period=next.periodKind;
  const result=await preview(next,input);
  expect(result.rows.some(row=>Object.values(row.values).includes(40))).toBe(true);
  return result;
 }})}/>);
 for(const kind of ['FQ','FY']){
  fireEvent.change(screen.getByLabelText('Fiscal period'),{target:{value:kind}});
  fireEvent.click(screen.getByRole('button',{name:'Calculate preview'}));
  await waitFor(()=>expect(screen.getByRole('button',{name:'Apply Statement model'})).toBeEnabled());
  expect(received?.bindings.fiscal).toEqual(candidate.bindings.fiscal);
  expect(received?.periodKind).toBe(kind);
 }
});

it('updates fiscal kind when explicit bounds were mapped without an initial kind',async()=>{
 const candidate=structuredClone(statement);
 delete candidate.bindings.fiscal.periodKind;
 candidate.bindings.fiscal.fiscalQuarterFieldId='quarter';
 let received:StatementIntent|undefined;
 render(<StatementPanel {...props({raw:candidate,columns:[...source.columns,{id:'quarter',label:'Quarter'}],onPreview:async next=>{received=next;return preview(statement);}})}/>);
 fireEvent.change(screen.getByLabelText('Fiscal period'),{target:{value:'FQ'}});
 fireEvent.click(screen.getByRole('button',{name:'Calculate preview'}));
 await waitFor(()=>expect(received).toBeDefined());
 expect(received?.bindings.fiscal.periodKind).toBe('FQ');
});

function applied(extra:Partial<StatementPanelProps>={}) {
 let saved:StatementIntent|undefined;
 render(<StatementPanel {...props({onCommit:async candidate=>{saved=candidate;return true;},...extra})}/>);
 return async()=>{
  fireEvent.click(screen.getByRole('button',{name:'Calculate preview'}));
  await waitFor(()=>expect(screen.getByRole('button',{name:'Apply Statement model'})).toBeEnabled());
  fireEvent.click(screen.getByRole('button',{name:'Apply Statement model'}));
  await waitFor(()=>expect(saved).toBeDefined());
  return saved!;
 };
}
const [,expensesSection,profitSection]=statement.template.sections;
const gross=statement.template.lines.find(l=>l.label==='gross_profit')!.id;
const picker=()=>screen.getByLabelText('Section gross_profit') as HTMLSelectElement;
const row=(label:string)=>screen.getByLabelText(`Label ${label}`).closest('.statement-line') as HTMLElement;
it('moves the line once and saves both affected section orders',async()=>{
 const raw=structuredClone(statement);raw.overrides.lineOrder[profitSection.id]=[...profitSection.lineIds].reverse();
 const apply=applied({raw});
 expect(within(screen.getByRole('region',{name:'Profit'})).getByLabelText('Label gross_profit')).toBeVisible();
 fireEvent.change(picker(),{target:{value:expensesSection.id}});
 expect(within(screen.getByRole('region',{name:'Expenses'})).getByLabelText('Label gross_profit')).toBeVisible();
 expect(within(screen.getByRole('region',{name:'Profit'})).queryByLabelText('Label gross_profit')).toBeNull();
 const saved=await apply();
 expect(saved.overrides.lineSection).toEqual({[gross]:expensesSection.id});
 expect(saved.overrides.lineOrder[expensesSection.id]).toEqual([...expensesSection.lineIds,gross]);
 expect(saved.overrides.lineOrder[profitSection.id]).toEqual([...profitSection.lineIds].reverse().filter(id=>id!==gross));
});
it('uses local section labels and clears placement when a line returns home',async()=>{
 const apply=applied();
 fireEvent.change(screen.getByLabelText('Section label Expenses'),{target:{value:'Costs'}});
 expect(within(picker()).getByRole('option',{name:'Costs'})).toBeVisible();
 fireEvent.change(picker(),{target:{value:expensesSection.id}});
 fireEvent.change(picker(),{target:{value:profitSection.id}});
 expect(picker().value).toBe(profitSection.id);
 expect(await apply()).toSatisfy((saved:StatementIntent)=>!('lineSection' in saved.overrides));
});
it("lists picker options in the user's section order",async()=>{
 const raw=structuredClone(statement);raw.overrides.sectionOrder=statement.template.sections.map(s=>s.id).reverse();
 applied({raw});
 expect(within(picker()).getAllByRole('option').map(o=>o.textContent)).toEqual(statement.template.sections.map(s=>s.label).reverse());
});
it('moves lines in both directions and disables controls at the ends',async()=>{
 const apply=applied();
 expect(screen.getByRole('button',{name:'Move gross_profit up'})).toBeDisabled();
 expect(screen.getByRole('button',{name:'Move Calculated gross profit down'})).toBeDisabled();
 fireEvent.click(screen.getByRole('button',{name:'Move operating_income up'}));
 expect(screen.getByRole('button',{name:'Move operating_income up'})).toBeDisabled();
 fireEvent.click(screen.getByRole('button',{name:'Move Calculated gross profit up'}));
 expect(screen.getByRole('button',{name:'Move Calculated gross profit down'})).toBeEnabled();
 fireEvent.click(screen.getByRole('button',{name:'Move Calculated gross profit down'}));
 expect(screen.getByRole('button',{name:'Move Calculated gross profit down'})).toBeDisabled();
 const saved=await apply();
 expect(saved.overrides.lineOrder[profitSection.id]).toEqual([profitSection.lineIds[1],gross,...profitSection.lineIds.slice(2)]);
});
it('returns a moved line home when reset',async()=>{
 const apply=applied();
 fireEvent.change(picker(),{target:{value:expensesSection.id}});
 fireEvent.click(within(row('gross_profit')).getByRole('button',{name:'Reset line'}));
 expect(within(screen.getByRole('region',{name:'Profit'})).getByLabelText('Label gross_profit')).toBeVisible();
 expect(picker().value).toBe(profitSection.id);
 expect(await apply()).toSatisfy((saved:StatementIntent)=>!('lineSection' in saved.overrides));
});

it('returns a moved line home before a new draft has source bindings',async()=>{
 render(<StatementPanel {...props({raw:undefined})}/>);
 fireEvent.change(picker(),{target:{value:expensesSection.id}});
 expect(picker()).toHaveValue(expensesSection.id);
 fireEvent.click(within(row('gross_profit')).getByRole('button',{name:'Reset line'}));
 expect(within(screen.getByRole('region',{name:'Profit'})).getByLabelText('Label gross_profit')).toBeVisible();
 expect(picker()).toHaveValue(profitSection.id);
 fireEvent.click(screen.getByRole('button',{name:'Calculate preview'}));
 expect(await screen.findByRole('alert')).toHaveTextContent('Invalid explicit source bindings.');
 expect(screen.getByRole('button',{name:'Apply Statement model'})).toBeDisabled();
});

it('resets section and then all overrides with an unfinished binding edit',()=>{
 render(<StatementPanel {...props()}/>);
 fireEvent.change(picker(),{target:{value:expensesSection.id}});
 const label=screen.getByLabelText('Section label Expenses');
 fireEvent.change(label,{target:{value:'Costs'}});
 const company=screen.getByRole('combobox',{name:'Company'});
 fireEvent.change(company,{target:{value:''}});

 const expenses=within(screen.getByRole('region',{name:'Expenses'}));
 fireEvent.click(expenses.getByRole('button',{name:'Reset section'}));
 expect(label).toHaveValue('Expenses');
 expect(picker()).toHaveValue(expensesSection.id);
 fireEvent.click(screen.getByRole('button',{name:'Reset all overrides'}));
 expect(picker()).toHaveValue(profitSection.id);
 expect(company).toHaveValue('');
});

it('keeps monetary bindings and formula identities when their lines move',async()=>{
 const apply=applied();
 const incomeSection=statement.template.sections[0];
 const formulaLine=statement.template.lines.find(line=>line.formula)!;
 const costId=statement.bindings.mappings.find(mapping=>mapping.sourceFieldId==='cost_of_revenue')!.lineId;
 fireEvent.change(screen.getByLabelText('Section cost_of_revenue'),{target:{value:incomeSection.id}});
 fireEvent.change(screen.getByLabelText('Section Calculated gross profit'),{target:{value:expensesSection.id}});
 const saved=await apply();
 expect(saved.overrides.lineSection).toEqual({[costId]:incomeSection.id,[formulaLine.id]:expensesSection.id});
 expect(saved.bindings).toEqual(statement.bindings);
 expect(saved.template).toEqual(statement.template);
});

it('shows section visibility inheritance after a line moves',()=>{
 render(<StatementPanel {...props()}/>);
 fireEvent.click(screen.getByLabelText('Visible section Expenses'));
 fireEvent.change(picker(),{target:{value:expensesSection.id}});
 expect(within(row('gross_profit')).getByText('Hidden by section')).toBeVisible();
 expect(screen.getByLabelText('Visible gross_profit')).toBeDisabled();
 expect(screen.getByLabelText('Visible gross_profit')).not.toBeChecked();
 fireEvent.change(picker(),{target:{value:profitSection.id}});
 expect(screen.getByLabelText('Visible gross_profit')).toBeEnabled();
 expect(screen.getByLabelText('Visible gross_profit')).toBeChecked();
});

it('prevents read-only viewers from moving or reordering lines',async()=>{
 render(<StatementPanel {...props({readonly:true})}/>);
 const user=userEvent.setup();
 expect(picker()).toBeDisabled();
 expect(screen.getByRole('button',{name:'Move operating_income up'})).toBeDisabled();
 expect(screen.getByRole('button',{name:'Move gross_profit down'})).toBeDisabled();
 await user.selectOptions(picker(),expensesSection.id);
 await user.click(screen.getByRole('button',{name:'Move gross_profit down'}));
 expect(picker()).toHaveValue(profitSection.id);
 const lines=within(screen.getByRole('region',{name:'Profit'})).getAllByRole('textbox',{name:/^Label /});
 expect(lines[0]).toHaveAccessibleName('Label gross_profit');
});
