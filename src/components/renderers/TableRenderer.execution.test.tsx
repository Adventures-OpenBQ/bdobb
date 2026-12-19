// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { statementStyle } from '../../lib/pivotPresentation/policy';
import { TableRenderer } from './TableRenderer';
import type { ExecutionTableView } from './TableRenderer';
vi.mock('@tanstack/react-virtual', () => ({ useVirtualizer: ({ count }: { count: number }) => ({ getVirtualItems: () => Array.from({ length: Math.min(count, 5) }, (_, index) => ({ index, start: index * 28, end: (index + 1) * 28 })), getTotalSize: () => count * 28, measureElement: () => {}, measure: () => {}, scrollToIndex: () => {} }) }));
it('workerResultsAreNotReaggregatedByTanStack and unloaded slots are scroll loading', () => {
  const rows = [{ revenue: 90 }, { revenue: 10 }];
  const execution: ExecutionTableView = { columns: [{ field: 'revenue', header: 'Revenue', cellDataType: 'number', renderFn: [], colorRules: [], hiddenByDefault: false }], count: 3, rowIds: ['group-b', 'group-a'], slot: i => ({ rowId: ['group-b', 'group-a'][i], groupPath: [], offset: i }), requestRange: () => {}, toggle: () => {}, totals: { revenue: 40 } };
  render(<TableRenderer data={rows} execution={execution} state={{ sorting: [{ id: 'revenue', desc: false }], columnFilters: [{ id: 'revenue', value: { min: 50 } }] }} />);
  expect(screen.getAllByText(/^(90|10)$/).map(x => x.textContent)).toEqual(['90', '10']);
  expect(screen.getByText('Loading rows…')).toBeInTheDocument();
  expect(screen.getByText('40')).toBeInTheDocument();
});
it('rendering uses the activated calculated schema while a hidden-field edit is pending', () => {
  const execution: ExecutionTableView = { columns: [{ field: 'revenue', header: 'Revenue', cellDataType: 'number', renderFn: [], colorRules: [], hiddenByDefault: false }], count: 1, rowIds: ['r'], slot: () => ({ rowId: 'r', groupPath: [], offset: 0 }), requestRange: () => {}, toggle: () => {}, totals: { revenue: 40 } };
  render(<TableRenderer data={[{ revenue: 10 }]} execution={execution} state={{ hidden: ['revenue'] }} onStateChange={() => {}} />);
  expect(screen.getByText('10')).toBeInTheDocument();
  expect(screen.getByText('40')).toBeInTheDocument();
});

it('worker totals follow pinned header/body order and share measured sticky offsets', () => {
  const widths: Record<string, number> = { a: 80, b: 120, c: 90, d: 70 };
  const measure = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return { width: widths[this.getAttribute('data-field') ?? ''] ?? 0, height: 28, top: 0, left: 0, right: 0, bottom: 28, x: 0, y: 0, toJSON: () => ({}) };
  });
  try {
    const execution: ExecutionTableView = { columns: ['a', 'b', 'c', 'd'].map(field => ({ field, header: field, cellDataType: 'number', renderFn: [], colorRules: [], hiddenByDefault: false })), count: 1, rowIds: ['r'], slot: () => ({ rowId: 'r', groupPath: [], offset: 0 }), requestRange: () => {}, toggle: () => {}, totals: { a: 101, b: 202, c: 303, d: 404 } };
    const { container } = render(<TableRenderer data={[{ a: 1, b: 2, c: 3, d: 4 }]} execution={execution} state={{ pinned: { b: 'left', d: 'left', c: 'right' } }} onStateChange={() => {}} />);
    const fields = (selector: string) => [...container.querySelectorAll(selector)].map(cell => cell.getAttribute('data-field'));
    expect(fields('thead th')).toEqual(['b', 'd', 'a', 'c']);
    expect(fields('tbody td')).toEqual(fields('thead th'));
    expect(fields('tfoot td')).toEqual(fields('thead th'));
    expect([...container.querySelectorAll('tfoot td')].map(cell => cell.textContent)).toEqual(['202', '404', '101', '303']);
    const b = container.querySelector('tfoot [data-field="b"]');
    const d = container.querySelector('tfoot [data-field="d"]');
    const c = container.querySelector('tfoot [data-field="c"]');
    expect(b).toHaveClass('pin-left');
    expect(d).toHaveClass('pin-left');
    expect(c).toHaveClass('pin-right');
    expect(d).toHaveStyle({ left: '120px', width: '70px' });
    expect(b).toHaveStyle({ width: '120px' });
    expect(c).toHaveStyle({ right: '0px' });
    expect((d as HTMLElement).style.left).toBe((container.querySelector('thead [data-field="d"]') as HTMLElement).style.left);
    expect((c as HTMLElement).style.right).toBe((container.querySelector('tbody [data-field="c"]') as HTMLElement).style.right);
  } finally { measure.mockRestore(); }
});

it('grand totals stay beneath the scrolling body and mirror horizontal scrolling', () => {
 const execution:ExecutionTableView={columns:[{field:'x',header:'X',cellDataType:'number',renderFn:[],colorRules:[],hiddenByDefault:false}],count:1,rowIds:['r'],slot:()=>({rowId:'r',groupPath:[],offset:0}),requestRange:()=>{},toggle:()=>{},totals:{x:5}};
 const {container}=render(<TableRenderer data={[{x:1}]} execution={execution} />);
 const scroll=container.querySelector('.table-scroll')! as HTMLElement;
 expect(scroll.querySelector('tfoot')).toBeNull();
 const footer=container.querySelector('.table-total-scroll')! as HTMLElement;
 expect(footer).not.toBeNull();
 scroll.scrollLeft=135;scroll.dispatchEvent(new Event('scroll',{bubbles:true}));
 expect(footer.scrollLeft).toBe(135);
});
it('footer column bindings named like prototypes use declared width fallback',()=>{
 const execution:ExecutionTableView={columns:[{field:'constructor',header:'Constructor',cellDataType:'number',renderFn:[],colorRules:[],hiddenByDefault:false}],count:1,rowIds:['r'],slot:()=>({rowId:'r',groupPath:[],offset:0}),requestRange:()=>{},toggle:()=>{},totals:{constructor:5}};
 const {container}=render(<TableRenderer data={[{constructor:1}]} execution={execution} />);
 expect(container.querySelector('tfoot [data-field="constructor"]')).toHaveStyle({width:'150px'});
});
it('bounds visible total context and retains the complete Page set in accessible detail',()=>{
 const label='Grand total · Scenario: '+Array.from({length:30},(_,i)=>`Selected member ${i}`).join(', ');
 const execution:ExecutionTableView={columns:[],count:0,rowIds:[],slot:()=>({groupPath:[],offset:0}),requestRange:()=>{},toggle:()=>{},totals:{},totalLabel:label};
 const {container}=render(<TableRenderer data={[]} execution={execution}/>);const context=container.querySelector('.table-total-context')!;expect(context.textContent!.length).toBeLessThanOrEqual(161);expect(context).toHaveAttribute('title',label);expect(container.querySelector('tfoot')).toHaveAttribute('aria-label',label);
});

it.each(['typescript','rust'] as const)('%s activated store output retains renderer schema, row order and totals',async engine=>{
 const {createTableExecutionStore}=await import('../../stores/tableExecutionStore');
 const {ProviderBoundary}=await import('../../test/tableProviderBoundary');
 const {input}=await import('../../lib/tableExecution/fixtures');
 vi.stubGlobal('Worker',ProviderBoundary);
 const store=createTableExecutionStore({engine,source:()=>({acquire:async()=>({kind:'dataset',dataset:input})})});
 try{
  store.syncDashboard({id:'renderer',name:'R',tabs:[{id:'t',name:'T',cards:[{id:'w',widgetId:'local_table',backendId:'builtin',params:{file:'f'},layout:{x:0,y:0,w:1,h:1},table:{sorting:[{id:'revenue',desc:true}],columnFilters:[{id:'revenue',value:{min:15}}]}}]}]});
  store.ensureTable('renderer','w');await store.settled('renderer');
  const view=store.readView('renderer','w'),executor=store.readExecutor('renderer','w')!,signal=new AbortController().signal;
  expect(view.status).toBe('ready');const block=await executor.rows(view.active!,{groupPath:[],offset:0,limit:10},signal),totals=await executor.totals(view.active!,signal);
  expect(block.rows.map(row=>row.values.revenue)).toEqual([90,20]);
  const execution:ExecutionTableView={columns:view.ready!.columns.map(c=>({field:c.id,header:c.label,cellDataType:c.dtype,renderFn:[],colorRules:[],hiddenByDefault:false})),count:view.ready!.topLevelCount,rowIds:block.rows.map(row=>row.id),slot:i=>({rowId:block.rows[i]?.id,groupPath:[],offset:i}),requestRange:()=>{},toggle:()=>{},totals:totals.values};
  const {container}=render(<TableRenderer data={block.rows.map(row=>row.values)} execution={execution} state={{sorting:[{id:'revenue',desc:false}]}}/>);
  expect([...container.querySelectorAll('tbody [data-field="revenue"]')].map(cell=>cell.textContent)).toEqual(['90','20']);
 }finally{store.disposeDashboard('renderer');vi.unstubAllGlobals();}
});

it("uses hidden board formatting from the same acquired worker row after sorting", async () => {
  const { datasetFromRows } = await import("../../lib/localTableData");
  const rows = [
    { _section: "Volatility" },
    { name: "CBOE VIX", price: 23.25, _fmt: { price: { decimalPlaces: 4 } } },
    { name: "VIX of VIX", price: 106.25, _fmt: { price: { decimalPlaces: 2 } } },
  ];
  const input = datasetFromRows(rows.map(row => ({ ...row })), "board", 1, "backend");
  const sorted = [input.rows[2], input.rows[1]];
  const execution: ExecutionTableView = {
    columns: ["name", "price"].map(field => ({ field, header: field, renderFn: [], colorRules: [], hiddenByDefault: false })),
    count: sorted.length, rowIds: sorted.map(row => row.id), boundsRows: rows,
    slot: i => ({ rowId: sorted[i].id, groupPath: [], offset: i }),
    requestRange: () => {}, toggle: () => {}, totals: {},
  };
  render(<TableRenderer marketBoard data={sorted.map(({ values }) => ({ price: values.price, name: values.name }))} execution={execution} />);
  expect(screen.getByText("CBOE VIX").closest("tr")).toHaveTextContent("23.2500");
  expect(screen.getByText("VIX of VIX").closest("tr")).toHaveTextContent("106.25");
});

it('statement section headings span all value columns and fold from the full row button', async () => {
 const {LABEL_FIELD}=await import('../../lib/pivotTable');
 const user=(await import('@testing-library/user-event')).default.setup();
 const toggle=vi.fn();
 const execution:ExecutionTableView={statement:true,columns:[LABEL_FIELD,'fy24','fy25'].map(field=>({field,header:field,cellDataType:'text',renderFn:[],colorRules:[],hiddenByDefault:false})),count:2,rowIds:['income','revenue'],slot:i=>({rowId:i?'revenue':'income',groupPath:[],offset:i,group:{path:i?['income','revenue']:['income'],childCount:1,open:true}}),requestRange:()=>{},toggle,totals:{},showTotals:false};
 const {container,rerender}=render(<TableRenderer data={[{[LABEL_FIELD]:'Income'},{[LABEL_FIELD]:'Revenue',fy24:1000,fy25:2000}]} execution={execution}/>);
 const heading=screen.getByRole('button',{name:'Collapse Income'});
 expect(heading).toHaveTextContent('Income');
 expect(container.querySelector('col')).toHaveStyle({width:'auto'});
 expect(container.querySelector('th[data-field]')).toHaveStyle({width:'auto'});
 expect(heading.closest('td')).toHaveAttribute('colspan','3');
 expect(heading.closest('tr')).toHaveClass('statement-section');
 expect(heading.closest('tr')?.querySelectorAll('td')).toHaveLength(1);
 await user.click(heading);
 expect(toggle).toHaveBeenCalledWith(['income']);
 expect(screen.getByText('1K')).toBeInTheDocument();
 expect(screen.getByText('2K')).toBeInTheDocument();
 rerender(<TableRenderer data={[{[LABEL_FIELD]:'Income'},{[LABEL_FIELD]:'Revenue',fy24:1000,fy25:2000}]} execution={{...execution,statement:false}}/>);
 expect(container.querySelector('tr.statement-section')).toBeNull();
});

function lookupView(rowIds: string[], visible: (string | undefined)[]): ExecutionTableView {
  return { columns: [{ field: 'label', header: 'Label', cellDataType: 'text', renderFn: [], colorRules: [], hiddenByDefault: false }], count: visible.length, rowIds, slot: index => ({ rowId: visible[index], groupPath: [], offset: index }), requestRange: () => {}, toggle: () => {}, totals: {} };
}

it('resolves cached slots by row identity and replaces values without remounting stable IDs', () => {
  const execution = lookupView(['a', 'b', 'c'], ['c', 'a', undefined]);
  const { container, rerender } = render(<TableRenderer data={[{ label: 'A' }, { label: 'B' }, { label: 'C' }]} execution={execution} />);
  const labels = () => [...container.querySelectorAll('tbody [data-field="label"]')].map(cell => cell.textContent);
  expect(labels()).toEqual(['C', 'A']);
  expect(screen.getByText('Loading rows…')).toBeInTheDocument();
  const c = container.querySelector('tr[data-row-id="c"]');
  rerender(<TableRenderer data={[{ label: 'Fresh A' }, { label: 'Fresh B' }, { label: 'Fresh C' }]} execution={execution} />);
  expect(labels()).toEqual(['Fresh C', 'Fresh A']);
  expect(container.querySelector('tr[data-row-id="c"]')).toBe(c);
});

it('keeps prototype-like row IDs separate from missing cached slots', () => {
  const execution = lookupView(['__proto__', 'constructor', 'toString'], ['toString', '__proto__', 'constructor', 'original', undefined]);
  const { container } = render(<TableRenderer data={[{ label: 'Prototype row', id: 'original' }, { label: 'Constructor row' }, { label: 'String row' }]} execution={execution} />);
  expect([...container.querySelectorAll('tbody [data-field="label"]')].map(cell => cell.textContent)).toEqual(['String row', 'Prototype row', 'Constructor row']);
  expect(screen.getAllByText('Loading rows…')).toHaveLength(2);
});

it('preserves the first cached match when a row ID occurs in overlapping deliveries', () => {
  const execution = lookupView(['same', 'same'], ['same']);
  render(<TableRenderer data={[{ label: 'First delivery' }, { label: 'Later delivery' }]} execution={execution} />);
  expect(screen.getByText('First delivery')).toBeInTheDocument();
  expect(screen.queryByText('Later delivery')).not.toBeInTheDocument();
});

it('row precision inherits the declared formatter and disabled abbreviation', () => {
 const execution: ExecutionTableView={columns:[
  {field:'rate',header:'Rate',format:{formatterFn:'normalizedPercent'},renderFn:[],colorRules:[],hiddenByDefault:false},
  {field:'amount',header:'Amount',format:{abbreviate:false},renderFn:[],colorRules:[],hiddenByDefault:false},
 ],count:1,rowIds:['r'],slot:()=>({rowId:'r',groupPath:[],offset:0}),requestRange:()=>{},toggle:()=>{},totals:{},rowFormats:new Map([['r',{rate:{decimalPlaces:3},amount:{decimalPlaces:2}}]])};
 render(<TableRenderer data={[{rate:0.123456,amount:1234.5}]} execution={execution}/>);
 expect(screen.getByText('12.346 %')).toBeInTheDocument();
 expect(screen.getByText('1,234.5')).toBeInTheDocument();
});

it('renders captured JPY cross rates at their declared row precision', async () => {
 const {default:fixture}=await import('../../test/fixtures/libre/fx-cross-rates.json');
 const {rowFormats}=await import('../../lib/rowFormats');
 const row=fixture.rows.find(row=>row.ccy==='JPY')!;
 const execution:ExecutionTableView={columns:['GBP','USD'].map(field=>({field,header:field,cellDataType:'number',renderFn:[],colorRules:[],hiddenByDefault:false})),count:1,rowIds:['jpy'],slot:()=>({rowId:'jpy',groupPath:[],offset:0}),requestRange:()=>{},toggle:()=>{},totals:{},rowFormats:new Map([['jpy',rowFormats([row],'_fmt')[0]]])};
 const {container}=render(<TableRenderer data={[row]} execution={execution}/>);
 expect(container.querySelector('tbody [data-field="GBP"]')).toHaveTextContent('0.004796');
 expect(container.querySelector('tbody [data-field="USD"]')).toHaveTextContent('0.006196');
 expect(container.querySelector('[data-field="_fmt"]')).toBeNull();
});

it('keeps captured FX precision in the in-thread sorted table fallback', async () => {
 const {default:fixture}=await import('../../test/fixtures/libre/fx-cross-rates.json');
 const {normalizeWidgets}=await import('../../lib/widgetsJson');
 const raw=structuredClone(fixture.widget);Object.assign(raw.data.table,{rowFormatField:'_fmt'});
 const spec=normalizeWidgets({x_fx_matrix:raw},'fx-fallback').widgets[0].table;
 const {container}=render(<TableRenderer data={fixture.rows} spec={spec} state={{sorting:[{id:'ccy',desc:false}]}}/>);
 const jpy=[...container.querySelectorAll('tbody tr')].find(row=>row.querySelector('[data-field="ccy"]')?.textContent==='JPY')!;
 expect(jpy.querySelector('[data-field="GBP"]')).toHaveTextContent('0.004796');
 expect(jpy.querySelector('[data-field="USD"]')).toHaveTextContent('0.006196');
 expect(container.querySelector('[data-field="_fmt"]')).toBeNull();
});
it('styles template summaries without indenting values or dropping formats and errors', async () => {
  const { LABEL_FIELD } = await import('../../lib/pivotTable');
  const execution: ExecutionTableView = {
    statement: true, count: 2, rowIds: ['income', 'margin'],
    columns: [LABEL_FIELD, 'rate', 'bad'].map(field => ({
      field, header: field, cellDataType: 'text', renderFn: [], colorRules: [], hiddenByDefault: false,
    })),
    slot: i => i
      ? { rowId: 'margin', groupPath: ['income'], offset: 0, role: 'subtotal' }
      : { rowId: 'income', groupPath: [], offset: 0, group: { path: ['income'], childCount: 1, open: true } },
    requestRange: vi.fn(), toggle: vi.fn(), showTotals: false, totals: {},
    rowFormats: new Map([['margin', { rate: { formatterFn: 'normalizedPercent' } }]]),
    rowErrors: new Map([['margin', { bad: { code: 'scope', message: 'Incompatible contexts' } }]]),
  };
  const { container } = render(<TableRenderer execution={execution}
    presentation={{ ...statementStyle, collapsible: false, bold: false, lines: 'none' }}
    data={[{ [LABEL_FIELD]: 'Income' }, { [LABEL_FIELD]: 'Margin', rate: 0.4, bad: 42 }]} />);
  expect(container.querySelector('.pivot-fold')).toBeNull();
  const row = screen.getByText('Margin').closest('tr');
  expect(row).toHaveAttribute('data-role', 'subtotal');
  expect(row).toHaveAttribute('data-depth', '1');
  expect(row).toHaveAttribute('data-lines', 'none');
  expect(row).toHaveAttribute('data-bold', 'false');
  expect(row?.querySelector('[data-pivot-label]')).toHaveTextContent('Margin');
  expect(screen.getByText("40 %")).toHaveClass('align-right');
  expect(screen.getByLabelText('Error: Incompatible contexts')).toBeVisible();
  expect(screen.queryByText('42')).toBeNull();
});

it.each([
  { linkedPivot: true, gutter: 0, idle: true },
  { linkedPivot: true, gutter: 17, idle: false },
  { linkedPivot: false, gutter: 0, idle: false },
])('only defers idle linked pivot scrollers with overlay scrollbars ($linkedPivot, $gutter)', ({linkedPivot, gutter, idle}) => {
  vi.useFakeTimers();
  const sizes = {offsetWidth: 360, clientWidth: 360 - gutter, offsetHeight: 240, clientHeight: 240 - gutter, scrollHeight: 1200};
  const spies = (Object.keys(sizes) as (keyof typeof sizes)[]).map(key =>
    vi.spyOn(HTMLElement.prototype, key, 'get').mockReturnValue(sizes[key]));
  try {
    const execution: ExecutionTableView = {
      linkedPivot, columns: [{ field: 'a', header: 'A', cellDataType: 'number', renderFn: [], colorRules: [], hiddenByDefault: false }],
      count: 1, rowIds: ['r'], slot: () => ({ rowId: 'r', groupPath: [], offset: 0 }),
      requestRange: () => {}, toggle: () => {}, totals: {},
    };
    const view = <TableRenderer data={[{ a: 1 }]} execution={execution} />;
    const {container, rerender} = render(view);
    const port = container.querySelector<HTMLElement>('.table-scroll')!;
    expect(port.hasAttribute('data-idle-pivot')).toBe(idle);
    if (linkedPivot) expect(port.tabIndex).toBe(0);
    const layout=port.closest('.table-execution-layout')!;
    layout.dispatchEvent(new Event('pointerenter'));
    expect(port.hasAttribute('data-idle-pivot')).toBe(idle);
    const totals = layout.querySelector('.table-total-scroll')!;
    totals.dispatchEvent(new Event('pointerenter'));
    port.dispatchEvent(new Event('pointerenter'));
    expect(port.hasAttribute('data-idle-pivot')).toBe(idle);
    if (idle) {
      const scrollBy = vi.fn();
      Object.defineProperty(port, 'scrollBy', {value: scrollBy});
      port.style.overflow = 'hidden';
      const first = new WheelEvent('wheel', {deltaY: 120, cancelable: true});
      port.dispatchEvent(first);
      expect(first.defaultPrevented).toBe(true);
      expect(scrollBy).toHaveBeenCalledWith({top:120,left:0,behavior:'instant'});
      port.dispatchEvent(new WheelEvent('wheel', {deltaY: 50, cancelable: true}));
      expect(scrollBy).toHaveBeenCalledOnce();
      vi.advanceTimersByTime(1200);
      const edge = new WheelEvent('wheel', {deltaY: -10, cancelable:true});
      port.dispatchEvent(edge);
      expect(edge.defaultPrevented).toBe(false);
      expect(port).toHaveAttribute('data-idle-pivot');
      port.dispatchEvent(new WheelEvent('wheel', {deltaY: 40, cancelable:true, ctrlKey:true}));
      expect(scrollBy).toHaveBeenCalledOnce();
      port.dispatchEvent(new WheelEvent('wheel', {deltaY: 40, cancelable:true}));
      expect(scrollBy).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(1200);
    }
    vi.advanceTimersByTime(250);
    expect(port.hasAttribute('data-idle-pivot')).toBe(idle);
    port.dispatchEvent(new Event('pointerdown'));
    expect(port).not.toHaveAttribute('data-idle-pivot');
    vi.advanceTimersByTime(1200);
    expect(port.hasAttribute('data-idle-pivot')).toBe(idle);
    layout.dispatchEvent(new Event('pointerenter'));
    vi.advanceTimersByTime(180);
    port.scrollTop = 100;
    port.scrollLeft = 72;
    port.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(400);
    port.scrollTop += 12;
    port.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(400);
    expect(port).not.toHaveAttribute('data-idle-pivot');
    port.dispatchEvent(new WheelEvent('wheel', {deltaY: 1}));
    vi.advanceTimersByTime(750);
    expect(port).not.toHaveAttribute('data-idle-pivot');
    layout.dispatchEvent(new Event('pointerenter'));
    vi.advanceTimersByTime(449);
    rerender(<TableRenderer data={[{ a: 2 }]} execution={{...execution}} />);
    expect(container.querySelector('.table-scroll')).toBe(port);
    expect(port).not.toHaveAttribute('data-idle-pivot');
    vi.advanceTimersByTime(1);
    expect(port.hasAttribute('data-idle-pivot')).toBe(idle);
    expect([port.scrollLeft, port.scrollTop]).toEqual([72, 112]);
    port.dispatchEvent(new Event('scroll'));
    expect(port).not.toHaveAttribute('data-idle-pivot');
    rerender(<TableRenderer data={[{ a: 2 }]} execution={{...execution, linkedPivot: false}} />);
    layout.dispatchEvent(new Event('pointerenter'));
    vi.advanceTimersByTime(1300);
    expect(port).not.toHaveAttribute('data-idle-pivot');
  } finally {
    vi.useRealTimers();
    spies.forEach(spy => spy.mockRestore());
  }
});

it('sticks linked split headers as a unit and leaves ordinary headers alone', () => {
  const execution: ExecutionTableView = {
    linkedPivot: true,
    columns: [{ field: 'east', header: 'Sales', source: 'sales', groupPath: ['East'],
      renderFn: [], colorRules: [], hiddenByDefault: false }],
    count: 1, rowIds: ['r'], slot: () => ({ rowId: 'r', groupPath: [], offset: 0 }),
    requestRange: () => {}, toggle: () => {}, totals: {},
  };
  const grid = (view: ExecutionTableView) => <TableRenderer data={[{ east: 2 }]} execution={view} />;
  const { container, rerender } = render(grid(execution));
  expect(container.querySelectorAll('thead.linked-split-header tr')).toHaveLength(2);
  rerender(grid({ ...execution, linkedPivot: false }));
  expect(container.querySelector('thead')).not.toHaveClass('linked-split-header');
  rerender(grid({ ...execution, columns: [{ ...execution.columns[0], groupPath: [] }] }));
  expect(container.querySelector('thead')).not.toHaveClass('linked-split-header');
});
