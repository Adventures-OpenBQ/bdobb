// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sqlAvailable } from '../lib/linkedSql/executor';
import { holdings, sqlCard } from '../lib/linkedSql/fixtures';
import { LOCAL_TABLE_ID } from '../lib/builtins';
import { grant, revokeAll } from '../lib/linkedSql/trust';
import { useDashboardStore } from '../stores/dashboardStore';
import { tableExecutionStore as runtime } from '../stores/tableExecutionStore';
import { LinkedSqlParameters, assertCurrentExport } from './LinkedSqlParameters';

// The SQL field is its textarea fallback here: the editor stand-in throws.
vi.mock('./SqlCodeEditor', () => ({ default: () => { throw Error('no editor in this file'); } }));

const applied = { version: 1 as const, sources: [{ alias: 'source', sourceWidgetId: 'lots' }], sql: 'SELECT * FROM source.presented' };
const source = { ...sqlCard, id: 'lots', title: 'Lots', widgetId: LOCAL_TABLE_ID, linkedSql: undefined };
const card = { ...sqlCard, linkedSql: applied };
const dashboard = { id: 'qa', name: 'Portfolio', tabs: [{ id: 't', name: 'First', cards: [card,source] }] };
const props = { dashboardId: 'qa', cardId: card.id, viewer: false };
const current = () => useDashboardStore.getState().dashboards[0].tabs[0].cards[0].linkedSql;
const editor = () => screen.getByRole('textbox',{name:'SQL'}) as HTMLTextAreaElement;
const click = (name:string) => fireEvent.click(screen.getByRole('button',{name}));
const dialog = () => screen.queryByRole('dialog',{name:'Linked SQL table'});
async function openEditor() {
  click('Edit SQL…');
  const shell = await screen.findByRole('dialog',{name:'Linked SQL table'});
  await waitFor(()=>expect(editor()).toBeEnabled());
  return within(shell);
}
const result = () => ({
  isCurrent: () => true, dispose: vi.fn(), signal: new AbortController().signal,
  dataset: { ...holdings, rows: Array.from({length:101}, (_,i)=>({id:String(i),values:{lot_id:String(i)}})) },
});

beforeEach(() => {
  vi.stubGlobal('Worker', class {});
  useDashboardStore.setState({dashboards:[structuredClone(dashboard)], viewer:false});
  vi.spyOn(runtime,'sqlAuthority').mockImplementation((dashboardId, cardId, definition) =>
    ({ dashboardId, cardId, definition, upstreamIdentities:['lots'], canReadAll:true, viewer:false }));
  const view = runtime.readView('qa','lots');
  vi.spyOn(runtime,'readView').mockReturnValue({...view,active:view.requested,stale:false,status:'ready'});
  vi.spyOn(runtime,'grantSql').mockImplementation((d,id,definition)=>grant(runtime.sqlAuthority(d,id,definition),definition.sql===applied.sql));
  vi.spyOn(runtime,'ensureTable').mockImplementation(()=>{});
});
afterEach(()=>{ act(()=>revokeAll()); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('draftIsolation',async()=>{
  let finish!: (value: ReturnType<typeof result>)=>void;
  const prepare = vi.spyOn(runtime,'prepareSql').mockResolvedValueOnce(result())
    .mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const apply = vi.spyOn(runtime,'applySql').mockRejectedValue(Error('SQL_QUERY'));
  render(<LinkedSqlParameters {...props}/>);
  await openEditor();
  const initialSql = editor().value;
  expect(initialSql).toBe('SELECT * FROM source.presented');
  click('Enable locally');
  click('Preview');
  const previewRows = (await screen.findByRole('table')).querySelectorAll('tbody tr');
  expect(previewRows).toHaveLength(100);
  expect(screen.getByText(/truncated/i)).toBeTruthy();
  click('Preview');
  fireEvent.change(editor(),{target:{value:'SELECT quantity FROM source'}});
  expect(prepare.mock.calls[1][4].aborted).toBe(true);
  const late = result();
  await act(async()=>finish(late));
  expect(screen.queryByRole('table')).toBeNull();
  expect(late.dispose).toHaveBeenCalled();
  const afterLatePreview = current();
  expect(afterLatePreview).toEqual(applied);
  click('Enable locally');
  click('Apply');
  await waitFor(()=>expect(apply).toHaveBeenCalled());
  expect(await screen.findByRole('alert')).toBeTruthy();
  const afterFailedApply = current();
  expect(afterFailedApply).toEqual(applied);
  click('Revert');
  expect(editor().value).toBe(initialSql);
});

it('purges a private preview on draft-only revocation',async()=>{
  const candidate=result();
  vi.spyOn(runtime,'prepareSql').mockResolvedValue(candidate);
  render(<LinkedSqlParameters {...props}/>);
  await openEditor();
  fireEvent.change(editor(),{target:{value:'SELECT quantity FROM source'}});
  click('Enable locally');
  click('Preview');
  await screen.findByRole('table');
  act(()=>runtime.revokeSql('qa',card.id));
  expect(candidate.dispose).toHaveBeenCalled();
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.getByRole('button',{name:'Preview'})).toBeDisabled();
});

it('keeps aliases through renames and flags unresolved SQL without rewriting it',async()=>{
  render(<LinkedSqlParameters {...props}/>);
  await openEditor();
  act(()=>useDashboardStore.setState({dashboards:[{...dashboard,tabs:[{id:'other',name:'Second',cards:[card,{...source,title:'Renamed'}]}]}]}));
  expect(screen.getByRole('option',{name:/Second.*Renamed/})).toHaveProperty('selected',true);
  const alias = screen.getByLabelText('Alias 1');
  expect(alias).toHaveProperty('value','source');
  fireEvent.change(alias,{target:{value:'positions'}});
  expect(editor().value).toBe(applied.sql);
  expect(screen.getByRole('alert')).toHaveTextContent(/source.*alias/i);
  expect(screen.getByRole('button',{name:'Apply'})).toBeDisabled();
  expect(screen.getByText(/sync.*literal/i)).toBeTruthy();
});

it('offers explicit repair only to editors',async()=>{
  useDashboardStore.setState({dashboards:[{...dashboard,tabs:[{id:'t',name:'T',cards:[card]}]}]});
  const ui=render(<LinkedSqlParameters {...props}/>);
  await openEditor();
  expect(screen.getByText(/source.*missing.*change/i)).toBeTruthy();
  expect(screen.getByRole('button',{name:'Enable locally'})).toBeDisabled();
  ui.rerender(<LinkedSqlParameters {...props} viewer/>);
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
});

it('refuses delivery after a previously ready export loses its revision or executor',()=>{
  const view=runtime.readView('qa',card.id);
  const executor={} as NonNullable<ReturnType<typeof runtime.readExecutor>>;
  const read=vi.spyOn(runtime,'readExecutor').mockReturnValue(executor);
  vi.spyOn(runtime,'sourceMatches').mockReturnValue(true);
  const check=()=>assertCurrentExport('qa',card.id,view.active,executor);
  expect(check).not.toThrow();
  read.mockReturnValueOnce(undefined);
  expect(check).toThrow();
  vi.mocked(runtime.readView).mockReturnValue({...view,active:{...view.requested,output:20}});
  expect(check).toThrow();
});

it('creates separate private prebound and library drafts and inspects real table scope',async()=>{
  vi.restoreAllMocks();
  const {Boundary}=await import('../test/tableWorkerBoundary');
  const {saveLocalFile}=await import('../lib/localFiles');
  vi.stubGlobal('Worker',Boundary);
  const file=await saveLocalFile(new File(['Company,Quantity\nA,2\nB,4\n'],'qa.csv'));
  const start={...dashboard,tabs:[{id:'t',name:'First',cards:[{...source,params:{file}}]}]};
  useDashboardStore.setState({dashboards:[start],activeId:'qa',activeTabId:'t'});
  const add=useDashboardStore.getState().addSqlCard;
  const prebound=await add('qa','t','lots');
  const unbound=await add('qa','t');
  const live=useDashboardStore.getState().dashboards[0];
  expect(live.tabs[0].cards.map(c=>c.linkedSql)).toEqual([undefined,undefined,undefined]);
  const release=runtime.acquireDashboard(live);
  try {
    await runtime.settled('qa');
    const ui=render(<LinkedSqlParameters {...props} cardId={prebound!}/>);
    await openEditor();
    expect(editor().value).toBe('SELECT * FROM source.presented');
    expect(screen.getByLabelText('Change source 1')).toHaveProperty('value','lots');
    click('Schema');
    await screen.findByText('base · 2');
    expect(screen.getByText('selected · 0')).toBeTruthy();
    expect(screen.getByText('presented · 2')).toBeTruthy();
    editor().setSelectionRange(7,8);
    fireEvent.click(screen.getAllByRole('button',{name:/Company ·/})[0]);
    expect(editor().value).toBe('SELECT "Company" FROM source.presented');
    click('Enable locally');
    expect(screen.getByRole('button',{name:'Apply'})).toBeEnabled();
    vi.spyOn(runtime.readExecutor('qa','lots')!,'sqlSnapshot').mockRejectedValueOnce(Error('private-sentinel'));
    click('Preview');
    const alert=await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/source.*snapshot.*restore/i);
    expect(alert).not.toHaveTextContent('private-sentinel');
    ui.rerender(<LinkedSqlParameters {...props} cardId={unbound!}/>);
    await waitFor(()=>expect(editor()).toBeEnabled());
    expect(screen.queryByLabelText('Change source 1')).toBeNull();
    click('+ Add card');
    fireEvent.change(screen.getByLabelText('Change source 1'),{target:{value:'lots'}});
    expect(screen.getByLabelText('Alias 1')).toHaveProperty('value','source');
    ui.unmount();
  } finally { release(); runtime.disposeDashboard('qa'); }
});

it('keeps unqualified native clients inert',()=>{
  vi.stubGlobal('isTauri',true);
  render(<LinkedSqlParameters {...props}/>);
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.getByText(/unavailable on this platform/i)).toBeTruthy();
});

it.each([
  ['darwin','tauri://localhost',true,true],
  ['ios','tauri://localhost',true,false],
  ['windows','tauri://localhost',true,false],
  ['darwin','tauri://localhost',false,false],
  ['darwin','tauri://other',true,false],
  ['darwin','https://localhost',true,false],
] as const)('gates native SQL for %s at %s with secure context=%s',(platform,url,secure,expected)=>{
  vi.stubGlobal('isTauri',true);
  vi.stubEnv('TAURI_ENV_PLATFORM',platform);
  vi.stubGlobal('isSecureContext',secure);
  vi.stubGlobal('location',new URL(url));
  expect(sqlAvailable()).toBe(expected);
});

it.each(['refresh','executor','revision'])('aborts in-flight preview on source %s before the worker resolves', async change=>{
  let notify!:()=>void;
  vi.spyOn(runtime,'subscribe').mockImplementation(listener=>{notify=listener;return ()=>{};});
  const executor={} as NonNullable<ReturnType<typeof runtime.readExecutor>>;
  const read=vi.spyOn(runtime,'readExecutor').mockReturnValue(executor);
  let resolve!: (value:ReturnType<typeof result>)=>void;
  const prepare=vi.spyOn(runtime,'prepareSql').mockImplementation(()=>new Promise(done=>{resolve=done;}));
  render(<LinkedSqlParameters {...props}/>);
  await openEditor();
  click('Enable locally');
  click('Preview');
  const signal=prepare.mock.calls[0][4];
  act(()=>notify());
  expect(signal.aborted).toBe(false);
  const previous=runtime.readView('qa','lots');
  if(change==='executor')read.mockReturnValue({...executor});
  else vi.mocked(runtime.readView).mockReturnValue(change==='refresh'
    ? {...previous,stale:true,status:'updating'} : {...previous,active:{...previous.requested,output:23}});
  act(()=>notify());
  expect(signal.aborted).toBe(true);
  const late=result();
  await act(async()=>resolve(late));
  expect(late.dispose).toHaveBeenCalled();
  expect(screen.queryByRole('table')).toBeNull();
});

it.each(['source','result'])('names the unsupported %s field without showing the cell value', async alias=>{
  const { SqlFieldError } = await import('../lib/linkedSql/fields');
  vi.spyOn(runtime,'prepareSql').mockRejectedValue(new SqlFieldError(alias,'quantity'));
  render(<LinkedSqlParameters {...props}/>);
  await openEditor();
  click('Enable locally');
  click('Preview');
  expect((await screen.findByRole('alert')).textContent).toContain(alias+'.quantity');
});

it('checks an approved draft without applying it and clears the verdict after an edit',async()=>{
  const prepare = vi.spyOn(runtime,'prepareSql').mockResolvedValue(result());
  const apply = vi.spyOn(runtime,'applySql');
  render(<LinkedSqlParameters {...props}/>);
  await openEditor();
  const check = screen.getByRole('button',{name:'Check SQL'});
  expect(check).toBeDisabled();
  fireEvent.change(editor(),{target:{value:'SELECT lot_id FROM source'}});
  click('Enable locally');
  fireEvent.click(check);
  expect(await screen.findByText(/SQL check passed/)).toBeVisible();
  expect(prepare.mock.calls[0][3]).toBe('check');
  expect(screen.getByRole('table',{name:'DESCRIBE result'})).toHaveTextContent('lot_id');
  expect(screen.queryByText('A1')).toBeNull();
  expect(apply).not.toHaveBeenCalled();
  expect(current()).toEqual(applied);
  fireEvent.change(editor(),{target:{value:'SELECT quantity FROM source'}});
  expect(screen.queryByText(/SQL check passed/)).toBeNull();
  expect(check).toBeDisabled();
});

it('explains duplicate output names before the draft can be enabled',async()=>{
  render(<LinkedSqlParameters {...props}/>);
  await openEditor();
  fireEvent.change(editor(),{target:{value:'SELECT lot_id AS id, symbol AS id FROM source'}});
  expect(screen.getByRole('alert')).toHaveTextContent('Duplicate output names');
  expect(screen.getByRole('button',{name:'Enable locally'})).toBeDisabled();
});

const summary = () => screen.getByRole('region',{name:'Linked SQL'});

it('summary statuses',()=>{
  useDashboardStore.setState({dashboards:[{...dashboard,tabs:[{id:'t',name:'First',cards:[{...card,linkedSql:undefined},source]}]}]});
  const ui=render(<LinkedSqlParameters {...props}/>);
  expect(summary()).toHaveTextContent('No query yet');
  // Unbound: no alias yet. The prebound case is in WidgetCard.linked.test.tsx.
  expect(summary()).not.toHaveTextContent('source');
  expect(summary().querySelector('pre')).toBeNull();
  act(()=>useDashboardStore.setState({dashboards:[structuredClone(dashboard)]}));
  expect(summary()).toHaveTextContent('Review required');
  act(()=>grant(runtime.sqlAuthority('qa',card.id,applied)));
  ui.rerender(<LinkedSqlParameters {...props}/>);
  const before=summary();
  expect(before).toHaveTextContent('Enabled locally');
  act(()=>revokeAll());
  expect(summary()).toBe(before);
  expect(summary()).toHaveTextContent('Review required');
});

it('summary excerpt',()=>{
  const five={...applied,sql:'SELECT *\nFROM source\nWHERE 1=1\nAND 2=2\nLIMIT 5'};
  useDashboardStore.setState({dashboards:[{...dashboard,tabs:[{id:'t',name:'First',cards:[{...card,linkedSql:five},source]}]}]});
  const ui=render(<LinkedSqlParameters {...props}/>);
  expect(summary().querySelector('pre')!.textContent).toBe('SELECT *\nFROM source\nWHERE 1=1\n…');
  const three={...applied,sql:'SELECT *\nFROM source\nLIMIT 5'};
  act(()=>useDashboardStore.setState({dashboards:[{...dashboard,tabs:[{id:'t',name:'First',cards:[{...card,linkedSql:three},source]}]}]}));
  ui.rerender(<LinkedSqlParameters {...props}/>);
  expect(summary().querySelector('pre')!.textContent).toBe('SELECT *\nFROM source\nLIMIT 5');
});

it('Edit SQL opens the shell',async()=>{
  render(<LinkedSqlParameters {...props}/>);
  const shell=await openEditor();
  expect(shell.getByText('Linked SQL table',{selector:'.bd-eyebrow'})).toBeTruthy();
  expect(shell.getByRole('heading',{level:2})).toHaveTextContent('SQL table');
  expect(shell.getByText('Join complete snapshots from cards on this dashboard with one read-only DuckDB query.')).toBeTruthy();
  const footer=dialog()!.querySelector('.bd-footer')!;
  expect(footer).toHaveTextContent('Workspace sync and exports include SQL literals. Keep secrets out of queries.');
  expect(within(footer as HTMLElement).getAllByRole('button').map(b=>b.textContent)).toEqual(['Revert','Check SQL','Preview','Apply']);
});

it('Escape discards the draft',async()=>{
  render(<LinkedSqlParameters {...props}/>);
  await openEditor();
  fireEvent.change(editor(),{target:{value:'SELECT lot_id FROM source'}});
  fireEvent.keyDown(document,{key:'Escape'});
  await waitFor(()=>expect(dialog()).toBeNull());
  expect(current()).toEqual(applied);
  await openEditor();
  expect(editor().value).toBe(applied.sql);
});

it('Apply closes the dialog',async()=>{
  const next={...applied,sql:'SELECT lot_id\nFROM source'};
  vi.spyOn(runtime,'applySql').mockImplementation(async()=>{
    useDashboardStore.setState(s=>({dashboards:s.dashboards.map(d=>({...d,tabs:d.tabs.map(t=>({...t,cards:t.cards.map(c=>c.id===card.id?{...c,linkedSql:next}:c)}))}))}));
  });
  render(<LinkedSqlParameters {...props}/>);
  await openEditor();
  fireEvent.change(editor(),{target:{value:next.sql}});
  click('Enable locally');
  click('Apply');
  await waitFor(()=>expect(dialog()).toBeNull());
  expect(summary().querySelector('pre')!.textContent).toBe(next.sql);
});

it('failed Apply stays open',async()=>{
  vi.spyOn(runtime,'applySql').mockRejectedValue(Error('SQL_QUERY'));
  render(<LinkedSqlParameters {...props}/>);
  await openEditor();
  click('Enable locally');
  click('Apply');
  await waitFor(()=>expect(dialog()!.querySelector('.bd-notice--error'))
    .toHaveTextContent('Check field names, duplicate output names and types. Try an explicit cast.'));
  expect(dialog()).not.toBeNull();
});
