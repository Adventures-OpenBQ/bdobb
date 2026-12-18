// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { memberLabel } from '../tableModel/pivotParams';
import { pivotValueKey } from '../pivotKeys';
import { LABEL_FIELD } from '../pivotTable';
import type { PlotlyFigure } from '../chartShapes';
import type { WidgetDataset, LinkedChartSettings, DatasetColumn, DatasetGroupMember } from './types';
import { buildBulletFigure } from './bulletFigure';
import { buildWaterfall } from './waterfallFigure';
import { decodeLinkedChartRecipe, isLegacyLinkedChartType } from './chartRecipes/settings';
import { color, escape, list } from './figureHelpers';
export type LinkedFigureResult =
    | { ok: true; figure: PlotlyFigure; revision: string; notes: string[] }
    | { ok: false; message: string; refused?: true };
type DatasetRows = WidgetDataset['rows'];
// shortcut: a Surface splits on these two field ids only (the FX vol table's), make it a setting when another source needs a different split.
export const SURFACE_SPLIT = ['pair', 'date'];
const MAX_SURFACES = 6;
const MAX_TICKS = 10;
/** Legend names for Rows mode: the label, disambiguated by group path and then by row order when it repeats. */
function rowNames(rows: DatasetRows, labels: string[]): string[] {
    const count = new Map<string, number>();
    for (const label of labels)
        count.set(label, (count.get(label) ?? 0) + 1);
    const names = rows.map((row, index) => count.get(labels[index])! > 1 ? [labels[index], ...(row.groupPath ?? []).map(m => `${m.field}: ${m.label ?? m.value}`)].join(' — ') : labels[index]);
    const used = new Set<string>();
    const nextSuffix = new Map<string, number>();
    return names.map(name => {
        let out = name;
        if (used.has(out)) {
            let suffix = nextSuffix.get(name) ?? 2;
            do { out = `${name} (${suffix++})`; } while (used.has(out));
            nextSuffix.set(name, suffix);
        }
        used.add(out);
        return out;
    });
}
/** A measure's series name: its split path labels, then its label. */
export function measureName(column: Pick<DatasetColumn, 'label' | 'splitPath'>): string {
    return [...(column.splitPath ?? []).map(member => String(member.label ?? member.value ?? '')), column.label].join(' — ');
}
/** Partition once per delivered revision, using the same typed identities as pivot Pages. */
export function chartPages(dataset: WidgetDataset, field: string) {
    const groups = new Map<string, {key: string; label: string; value: unknown; rows: DatasetRows}>();
    const labels = new Set<string>(), repeated = new Set<string>();
    for (const row of dataset.rows) {
        const value = row.values[field];
        const key = pivotValueKey(value);
        let member = groups.get(key);
        if (!member) {
            const label = memberLabel(key);
            if (labels.has(label)) repeated.add(label);
            labels.add(label);
            member = {key, label, value, rows: []};
            groups.set(key, member);
        }
        member.rows.push(row);
    }
    const members = [...groups.values()];
    const compare = new Intl.Collator('en', {numeric: true}).compare;
    members.sort((a, b) => compare(a.label, b.label) || compare(a.key, b.key));
    for (const member of members) {
        if (repeated.has(member.label)) member.label += ' (' + JSON.parse(member.key)[0] + ')';
    }
    return {members, label: dataset.columns.find(c => c.id === field)?.label ?? field};
}

function leafDepth(rows: DatasetRows) {
    return rows.reduce((n, row) => Math.max(n, row.groupPath?.length ?? 0), 0);
}

function numericCell(raw: unknown, column: DatasetColumn) {
    const nonnegative = column.aggregation === 'count' || column.sqlInteger === 'uint64';
    const n = typeof raw === 'bigint' && (nonnegative || column.sqlInteger === 'int64')
        && raw >= (nonnegative ? 0n : BigInt(Number.MIN_SAFE_INTEGER)) && raw <= BigInt(Number.MAX_SAFE_INTEGER)
        ? Number(raw) : raw;
    return typeof n === 'number' && Number.isFinite(n) && (column.aggregation !== 'count' || Number.isSafeInteger(n)) ? n : undefined;
}

/** Presentation only: the worker has already selected, ordered and aggregated these rows. */
export function buildLinkedFigure(dataset: WidgetDataset, settings: LinkedChartSettings, theme: 'light' | 'dark', maxDecimals = 2, scaleDataset?: WidgetDataset): LinkedFigureResult {
    const recipe = decodeLinkedChartRecipe(settings, settings.type);
    if (recipe)
        return { ok: false, refused: true, message: recipe.ok ? 'Render this financial recipe with the linked chart worker.' : recipe.message };
    if (!isLegacyLinkedChartType(settings.type))
        return { ok: false, refused: true, message: 'Choose a supported linked chart type.' };
    if (new Set(settings.measures).size !== settings.measures.length)
        return { ok: false, refused: true, message: 'Choose each numeric measure only once.' };
    if (settings.type === 'surface' && isPivoted(dataset.columns))
        return pivotSurface(dataset, settings, theme);
    if (settings.type === 'bullet')
        return buildBulletFigure(dataset, settings, theme, maxDecimals);
    const heatPivot = settings.type === 'heatmap' && isPivoted(dataset.columns);
    if (heatPivot) {
        if (!settings.height) return { ok: false, message: 'Choose a value for the heatmap.' };
        const splits = expiryColumns(dataset.columns, settings.height);
        if (!splits.length) return { ok: false, message: 'The heatmap value is unavailable. Repair chart fields.' };
        const depth = leafDepth(dataset.rows);
        dataset = { ...dataset, rows: dataset.rows.filter(row => (row.groupPath?.length ?? 0) === depth) };
        settings = { ...settings, category: LABEL_FIELD, measures: splits.filter(c => !settings.measures.length || settings.measures.includes(c.id)).map(c => c.id) };
    }
    const columns = new Map(dataset.columns.map(c => [c.id, c]));
    if (settings.category === undefined || !columns.has(settings.category))
        return { ok: false, message: 'Choose an available category field.' };
    if (!settings.measures.length)
        return { ok: false, message: 'Choose chart fields: select one or more numeric measures.' };
    const category = settings.category;
    const ids = dataset.rows.map(r => r.id);
    const labels = dataset.rows.map(r => String(r.values[category] ?? ''));
    const measures: { id: string; name: string; colorKey: string; column: DatasetColumn; aggregation?: string; values: (number | null)[]; text: string[] }[] = [];
    for (const id of settings.measures) {
        const column = columns.get(id);
        if (!column)
            return { ok: false, message: `Measure ${id} is unavailable. Repair chart fields.` };
        if (column.dtype && column.dtype !== 'number')
            return { ok: false, message: `Measure ${column.label} is not numeric.` };
        const values: (number | null)[] = [];
        for (const row of dataset.rows) {
            const raw = row.values[id];
            if (raw === null || raw === undefined) {
                values.push(null);
                continue;
            }
            const n = numericCell(raw, column);
            if (n === undefined)
                return { ok: false, message: `Measure ${column.label} contains non-numeric or unsafe values.` };
            values.push(n);
        }
        const split = column.splitPath ?? [];
        const name = [...split.map(member => String(member.label ?? member.value ?? '')), column.label].join(' — ');
        const colorKey = split.length ? JSON.stringify(split.map(member => [member.categoryId ?? member.field, member.memberKey ?? pivotValueKey(member.value)])) : id;
        const text = settings.type === 'heatmap' ? [] : dataset.rows.map((row, index) => [escape(labels[index]), ...(row.groupPath ?? []).map(m => `${escape(m.field)}: ${escape(m.label ?? m.value)}`), ...(column.splitPath ?? []).map(m => `${escape(m.field)}: ${escape(m.label ?? m.value)}`), `${escape(column.label)}${column.aggregation ? ` (${column.aggregation})` : ''}: ${values[index] ?? 'Missing'}`].join('<br>'));
        measures.push({ id, name, colorKey, column, aggregation: column.aggregation, values, text });
    }
    if (settings.type === 'heatmap') {
        // Keep source order, even when the user ticks measures in another order.
        const byId = new Map(measures.map(m => [m.id, m]));
        const ordered = dataset.columns.flatMap(c => byId.has(c.id) ? [byId.get(c.id)!] : []);
        const rowLabels = dataset.rows.map((row, i) => heatPivot && row.groupPath?.length ? row.groupPath.map(memberText).join(' — ') : labels[i]);
        const columnLabels = ordered.map(m => heatPivot ? m.column.splitPath!.map(memberText).join(' — ') : m.name);
        const z = rowLabels.map((_, i) => ordered.map(m => m.values[i]));
        const splitTitle = ordered[0]?.column.splitPath?.map(m => m.field).join(' › ');
        const monthNames = columnLabels.every(s => /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)$/i.test(s));
        let extent = 0;
        if (scaleDataset) {
            // Keep the colour mapping stable without building figures for inactive pages.
            const depth = heatPivot ? leafDepth(scaleDataset.rows) : 0;
            for (const row of scaleDataset.rows) {
                if (heatPivot && (row.groupPath?.length ?? 0) !== depth) continue;
                for (const {id, column} of ordered) {
                    const value = numericCell(row.values[id], column);
                    if (value !== undefined) extent = Math.max(extent, Math.abs(value));
                }
            }
        } else {
            for (const row of z) for (const value of row) if (value !== null) extent = Math.max(extent, Math.abs(value));
        }
        return heatmapFigure(rowLabels, columnLabels, z, columns.get(category)!.label, splitTitle || (monthNames ? 'Month' : 'Measure'),
            heatPivot ? ordered[0].column.label : '', settings, theme, extent || 1);
    }
    if (settings.type === 'surface') {
        // x = category, y = measure, z = value: one plot per pair/date present in the rows, on one shared colour scale.
        // The measure axis runs in the source's column order (expiries in term order), not the order the boxes were ticked.
        const position = new Map(dataset.columns.map((c, i) => [c.id, i]));
        measures.sort((a, b) => position.get(a.id)! - position.get(b.id)!);
        const split = SURFACE_SPLIT.filter(id => id !== category && columns.has(id));
        if (dataset.rows.some(row => typeof row.values[category] !== 'string' && !(typeof row.values[category] === 'number' && Number.isFinite(row.values[category]))))
            return { ok: false, refused: true, message: 'Surface category values must be text or finite numbers.' };
        const groups = new Map<string, number[]>();
        dataset.rows.forEach((row, r) => {
            // Display labels can contain the separator; they are not group identities.
            const key = JSON.stringify(split.map(id => row.values[id] ?? ''));
            groups.set(key, [...(groups.get(key) ?? []), r]);
        });
        if (groups.size > MAX_SURFACES)
            return { ok: false, refused: true, message: `Surface draws at most ${MAX_SURFACES} plots — the rows hold ${groups.size} ${split.join('/')} combinations.` };
        if ([...groups.values()].some(rows => rows.length < 2))
            return { ok: false, refused: true, message: 'Surface needs at least two rows per plot.' };
        const numeric = dataset.rows.every(row => typeof row.values[category] === 'number');
        const revision = JSON.stringify([settings.type, settings.category, settings.measures]);
        const axisLabel = escape(columns.get(category)!.label);
        // A line keeps the full hover; a surface cell names the category and the measure.
        const plots = [...groups.values()].map((rows): Plot => ({ title: split.map(id => String(dataset.rows[rows[0]].values[id] ?? '')).join(' — '), x: rows.map((r, i) => numeric ? dataset.rows[r].values[category] as number : i), xTicks: numeric ? undefined : rows.map(r => labels[r]),
            y: measures.map((_, i) => i), yTicks: measures.map(m => m.name), colorKeys: measures.map(m => m.colorKey), z: measures.map(m => rows.map(r => m.values[r])),
            text: measures.map(m => rows.map(r => measures.length === 1 ? m.text[r] : `${axisLabel}: ${escape(labels[r])}<br>${escape(m.name)}: ${m.values[r] ?? 'Missing'}`)) }));
        return surfaceFigure(plots, axisLabel, revision, theme);
    }
    const pie = settings.type === 'pie';
    if (pie && measures.length > 1)
        return { ok: false, refused: true, message: 'Pie shows one measure — choose one' };
    // Pie always uses the Rows layout with its one measure as the only position.
    const fromRows = pie || (settings.type !== 'waterfall' && settings.seriesFrom === 'rows');
    const revision = JSON.stringify([settings.type, settings.category, settings.measures, ...(settings.type === 'waterfall' ? [] : [settings.display]), ...(fromRows ? ['rows'] : [])]);
    const background = theme === 'dark' ? '#1e242e' : '#ffffff';
    const frame = { paper_bgcolor: background, plot_bgcolor: background, font: { color: theme === 'dark' ? '#dfe4ec' : '#1a1f28' } };
    const legend = { orientation: 'h', x: 0.5, xanchor: 'center', y: -0.3, yanchor: 'top' };
    const margin = { l: 48, r: 12, t: 12, b: 80 };
    if (settings.type === 'waterfall') {
        const walk = buildWaterfall(dataset.rows, labels, measures);
        if (!walk.ok)
            return walk;
        return { ok: true, revision, notes: walk.notes, figure: { data: walk.data, layout: { uirevision: revision, margin, waterfallmode: 'group', xaxis: walk.xaxis, showlegend: true, legend, ...frame } } };
    }
    // The series-by-position matrix: Columns mode has a series per measure over row positions; Rows mode transposes it.
    let positions: string[], ticks: string[], series: { name: string; colorKey: string; values: (number | null)[]; text: string[] }[];
    if (fromRows) {
        const names = rowNames(dataset.rows, labels);
        positions = measures.map(m => m.id);
        ticks = measures.map(m => m.name);
        series = dataset.rows.map((row, r) => {
            const values = measures.map(m => m.values[r]);
            const hoverHead = [escape(names[r]), ...(row.groupPath ?? []).map(m => `${escape(m.field)}: ${escape(m.label ?? m.value)}`)];
            return {
                name: names[r],
                colorKey: JSON.stringify([pivotValueKey(row.values[category]), ...(row.groupPath ?? []).map(m => [m.categoryId ?? m.field, m.memberKey ?? pivotValueKey(m.value)])]),
                values,
                text: measures.map((m, i) => [...hoverHead, `${escape(m.name)}${m.aggregation ? ` (${m.aggregation})` : ''}: ${values[i] ?? 'Missing'}`].join('<br>')),
            };
        });
    } else {
        positions = ids;
        ticks = labels;
        series = measures;
    }
    const notes: string[] = [];
    if (pie || (settings.display === 'percent' && settings.type !== 'line')) {
        // Cells in table-row order, then measure order, whichever way the series run.
        const cells = dataset.rows.flatMap((_, r) => measures.map((_, m) => fromRows ? [r, m] : [m, r]));
        const item = ([s, p]: number[]) => `${series[s].name} (${ticks[p]})`;
        const negative = cells.filter(([s, p]) => series[s].values[p]! < 0);
        if (negative.length)
            return { ok: false, refused: true, message: `Can't show shares of negative values: ${list(negative.map(item))}.` };
        const totals = positions.map((_, p) => series.reduce((sum, s) => sum + (s.values[p] ?? 0), 0));
        const zero = positions.flatMap((_, p) => totals[p] === 0 && series.some(s => s.values[p] !== null) ? [ticks[p]] : []);
        if (zero.length)
            return { ok: false, refused: true, message: `Can't show shares of a zero total: ${list(zero)}.` };
        const missing = cells.filter(([s, p]) => series[s].values[p] === null);
        if (missing.length)
            notes.push(`Missing: ${list(missing.map(item))}`);
        series = series.map(s => ({ ...s, text: s.text.map((t, p) => s.values[p] === null ? t : `${t}<br>Share: ${(s.values[p]! / totals[p] * 100).toFixed(1)}%`) }));
    }
    if (pie) {
        const present = series.filter(s => s.values[0] !== null);
        const trace = { type: 'pie', labels: present.map(s => s.name), values: present.map(s => s.values[0]), marker: { colors: present.map(s => color(s.colorKey)) }, text: present.map(s => s.text[0]), hovertemplate: '%{text}<extra></extra>', textinfo: 'percent', sort: false };
        return { ok: true, revision, notes, figure: { data: [trace], layout: { uirevision: revision, margin, showlegend: true, legend, ...frame } } };
    }
    const horizontal = settings.type === 'bar';
    const traces = series.map(({ name, colorKey, values, text }) => {
        const seriesColor = color(colorKey);
        return { type: settings.type === 'line' ? 'scatter' : 'bar', name, x: horizontal ? values : positions, y: horizontal ? positions : values, ...(settings.type === 'line' ? { mode: 'lines+markers', connectgaps: false, line: { color: seriesColor } } : { orientation: horizontal ? 'h' : 'v', textposition: 'none' }), marker: { color: seriesColor }, text, hovertemplate: '%{text}<extra></extra>' };
    });
    const percent = settings.display === 'percent' && settings.type !== 'line';
    const axis = { type: 'category', categoryorder: 'array', categoryarray: positions, tickmode: 'array', tickvals: positions, ticktext: ticks };
    return { ok: true, revision, notes, figure: { data: traces, layout: { uirevision: revision, margin, barmode: settings.display === 'stacked' || percent ? 'stack' : 'group', ...(percent ? { barnorm: 'percent', [horizontal ? 'xaxis' : 'yaxis']: { ticksuffix: '%' } } : {}), [horizontal ? 'yaxis' : 'xaxis']: axis, showlegend: true, legend, ...frame } } };
}
/** A single categorical grid shares one symmetric scale across all visible groups. */
function heatmapFigure(rows: string[], columns: string[], z: (number | null)[][], rowTitle: string, columnTitle: string,
    valueTitle: string, settings: LinkedChartSettings, theme: 'light' | 'dark', extent: number): LinkedFigureResult {
    const percent = settings.heatmapPercent === true;
    const revision = JSON.stringify(['heatmap', settings.category, settings.height, settings.measures, percent]);
    const formatter = new Intl.NumberFormat('en-US', {maximumSignificantDigits: 5});
    const text = z.map(row => row.map(value => value === null ? '' : percent ? value.toFixed(2) + '%' : formatter.format(value)));
    const hovertext = text.map((row, i) => row.map((value, j) => value ?
        [escape(rowTitle) + ': ' + escape(rows[i]), escape(columnTitle) + ': ' + escape(columns[j]),
            (valueTitle ? escape(valueTitle) + ': ' : '') + value].join('<br>') : ''));
    // Integer positions keep duplicate labels distinct and prevent Plotly date coercion.
    const axis = (labels: string[], title: string) => ({
        title: { text: escape(title) }, type: 'linear', tickmode: 'array', tickvals: labels.map((_, i) => i),
        ticktext: labels.map(escape), automargin: true, showgrid: false, zeroline: false,
    });
    const dark = theme === 'dark';
    const coloraxis = {
        cmin: -extent, cmax: extent, cmid: 0,
        colorscale: [[0, '#b34339'], [0.5, '#f4f1e7'], [1, '#087c70']],
        colorbar: { ticksuffix: percent ? '%' : '', thickness: 12, len: 0.9 },
    };
    const data = [{type: 'heatmap', z, coloraxis: 'coloraxis', text, texttemplate: '%{text}', hovertext,
        hoverinfo: 'text', hoverongaps: false, connectgaps: false, zsmooth: false, xgap: 1, ygap: 1}];
    const layout = { uirevision: revision, coloraxis, xaxis: axis(columns, columnTitle), yaxis: {...axis(rows, rowTitle), autorange: 'reversed'},
        margin: {l: 56, r: 34, t: 10, b: 44}, paper_bgcolor: dark ? '#1e242e' : '#ffffff',
        plot_bgcolor: dark ? '#343e4e' : '#d6dde5', font: {color: dark ? '#dfe4ec' : '#1a1f28'} };
    return {ok: true, figure: {data, layout}, revision, notes: []};
}
/** One plot of a Surface: x by row, y by column, z[column][row]. */
type Plot = { title: string; x: number[]; xTicks?: string[]; y: number[]; yTicks: string[]; colorKeys: string[]; z: (number | null)[][]; text: string[][] };
/** Plots side by side, titled: a plot with one column draws as a line, the others as 3-D scenes on one colour scale. */
function surfaceFigure(plots: Plot[], axisLabel: string, revision: string, theme: 'light' | 'dark'): LinkedFigureResult {
    const background = theme === 'dark' ? '#1e242e' : '#ffffff';
    const titles = plots.flatMap(({ title }, g) => title ? [{ text: escape(title), xref: 'paper', yref: 'paper', x: (g + 0.5) / plots.length, y: 1, xanchor: 'center', yanchor: 'bottom', showarrow: false }] : []);
    const font = { color: theme === 'dark' ? '#dfe4ec' : '#1a1f28' };
    // Positions, not names: this bundle's 3-D scene does not mesh a surface over a string axis, so text axes are ticked by position.
    // At most MAX_TICKS labels, evenly across the members with the first and last always shown; every member is still plotted.
    const ticked = (vals: number[], text?: string[]) => {
        if (!text)
            return {};
        const keep = vals.length <= MAX_TICKS ? vals.map((_, i) => i) : Array.from({ length: MAX_TICKS }, (_, i) => Math.round(i * (vals.length - 1) / (MAX_TICKS - 1)));
        return { tickmode: 'array', tickvals: keep.map(i => vals[i]), ticktext: keep.map(i => text[i]) };
    };
    // A plot with one column draws as a line in its own slot g, on its own 2-D axes numbered by line.
    const axes: Record<string, unknown> = {};
    const line = (p: Plot, g: number) => {
        const k = Object.keys(axes).length / 2, n = k ? String(k + 1) : '', lineColor = color(p.colorKeys[0]);
        axes[`xaxis${n}`] = { domain: [g / plots.length + (g ? 0.04 : 0), (g + 1) / plots.length - (g < plots.length - 1 ? 0.04 : 0)], anchor: `y${n}`, title: { text: axisLabel }, ...ticked(p.x, p.xTicks) };
        axes[`yaxis${n}`] = { anchor: `x${n}`, title: { text: k ? '' : escape(p.yTicks[0]) } };
        return { type: 'scatter', mode: 'lines+markers', connectgaps: false, xaxis: `x${n}`, yaxis: `y${n}`, x: p.x, y: p.z[0], line: { color: lineColor }, marker: { color: lineColor }, text: p.text[0], hovertemplate: '%{text}<extra></extra>' };
    };
    if (plots.every(p => p.z.length === 1)) {
        // One measure has no second axis to mesh over: each plot draws as a line across the category.
        const lines = plots.map(line);
        return { ok: true, revision, notes: [], figure: { data: lines, layout: { uirevision: revision, margin: { l: 56, r: 12, t: 28, b: 48 }, showlegend: false, annotations: titles, paper_bgcolor: background, plot_bgcolor: background, font, ...axes } } };
    }
    const scenes: Record<string, unknown> = {};
    const data = plots.map((p, g) => {
        if (p.z.length === 1)
            return line(p, g);
        const scene = g ? `scene${g + 1}` : 'scene';
        scenes[scene] = { domain: { x: [g / plots.length, (g + 1) / plots.length] }, bgcolor: background, xaxis: { title: { text: axisLabel }, ...ticked(p.x, p.xTicks) }, yaxis: { title: { text: '' }, ...ticked(p.y, p.yTicks) }, zaxis: { title: { text: '' } } };
        return { type: 'surface', scene, name: p.title, coloraxis: 'coloraxis', x: p.x, y: p.y, z: p.z, text: p.text, hovertemplate: '%{text}<extra></extra>' };
    });
    // Plotly's mesh draws only cells in a complete 2-by-2 block of finite cells, so only those set the shared colour range.
    const drawn = plots.filter(p => p.z.length > 1).flatMap(p => p.z.flatMap((col, c) => col.flatMap((v, r) => v !== null && [[c - 1, r - 1], [c - 1, r], [c, r - 1], [c, r]].some(([c0, r0]) => [0, 1].every(dc => [0, 1].every(dr => p.z[c0 + dc]?.[r0 + dr] != null))) ? [v] : [])));
    const coloraxis = { colorscale: 'Viridis', ...(drawn.length ? { cmin: Math.min(...drawn), cmax: Math.max(...drawn) } : {}) };
    // A line beside the scenes needs the 2-D margins for its tick labels.
    return { ok: true, revision, notes: [], figure: { data, layout: { uirevision: revision, margin: { l: 0, r: 0, t: 28, b: 0 }, coloraxis, annotations: titles, paper_bgcolor: background, font, ...scenes, ...(Object.keys(axes).length ? { margin: { l: 56, r: 12, t: 28, b: 48 }, showlegend: false, plot_bgcolor: background, ...axes } : {}) } } };
}
export function isPivoted(columns: readonly DatasetColumn[]): boolean { return columns.some(c => !!c.splitPath?.length); }
/** One entry per distinct report value (measureId) among split columns, in column order. */
export function reportValues(columns: readonly DatasetColumn[]): { id: string; label: string }[] {
    const seen = new Map<string, string>();
    for (const c of columns)
        if (c.splitPath?.length && c.measureId !== undefined && !seen.has(c.measureId)) seen.set(c.measureId, c.label);
    return [...seen].map(([id, label]) => ({ id, label }));
}
/** The split columns of one report value, in column order. */
export function expiryColumns(columns: readonly DatasetColumn[], height: string): DatasetColumn[] { return columns.filter(c => c.splitPath?.length && c.measureId === height); }
const memberText = (m: DatasetGroupMember) => m.label ?? String(m.value);
const finite = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : null;
const firstFinite = (vals: unknown[]) => vals.map(finite).find(v => v !== null) ?? null;
const splitKey = (c: DatasetColumn) => JSON.stringify(c.splitPath!.map(m => m.memberKey ?? pivotValueKey(m.value)));
/** A pivot report: one surface per outer row group, Strike rows by Height's split (expiry) columns; `measures` picks expiries, empty is all. */
function pivotSurface(dataset: WidgetDataset, settings: LinkedChartSettings, theme: 'light' | 'dark'): LinkedFigureResult {
    const values = reportValues(dataset.columns);
    const { height, spaceRowsBy, spaceColumnsBy, measures } = settings;
    if (!height)
        return { ok: false, message: 'Choose chart fields: select a value for Height.' };
    for (const id of [height, spaceRowsBy, spaceColumnsBy])
        if (id !== undefined && !values.some(v => v.id === id))
            return { ok: false, message: `Field ${id} is unavailable. Repair chart fields.` };
    const label = (id: string) => values.find(v => v.id === id)!.label;
    const heights = expiryColumns(dataset.columns, height).filter(c => !measures.length || measures.includes(c.id));
    const depth = Math.max(0, ...dataset.rows.map(r => r.groupPath?.length ?? 0));
    const leaf = dataset.rows.filter(r => (r.groupPath?.length ?? 0) === depth);
    if (leaf.some(r => heights.some(c => r.values[c.id] != null && finite(r.values[c.id]) === null)))
        return { ok: false, message: `Value ${label(height)} contains non-numeric or unsafe values.` };
    const groups = new Map<string, DatasetRows>();
    for (const row of leaf) {
        const key = JSON.stringify((row.groupPath ?? []).slice(0, -1).map(m => [m.categoryId ?? m.field, m.memberKey ?? pivotValueKey(m.value)]));
        groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    if (groups.size > MAX_SURFACES)
        return { ok: false, refused: true, message: `Surface draws at most ${MAX_SURFACES} plots — the rows hold ${groups.size} ${(leaf[0].groupPath ?? []).slice(0, -1).map(m => m.field).join('/')} combinations.` };
    const plots: Plot[] = [];
    for (const group of groups.values()) {
        const title = (group[0].groupPath ?? []).slice(0, -1).map(memberText).join(' — ');
        const rows = group.filter(r => heights.some(c => finite(r.values[c.id]) !== null));
        const cols = heights.filter(c => rows.some(r => finite(r.values[c.id]) !== null));
        if (!cols.length)
            continue; // none of the ticked expiries has data for this underlying
        if (rows.length < 2)
            return { ok: false, refused: true, message: 'Surface needs at least two rows per plot.' };
        const members = rows.map(r => r.groupPath?.[depth - 1]);
        if (!spaceRowsBy && members.some(m => typeof m?.value === 'number' && !Number.isFinite(m.value)))
            return { ok: false, refused: true, message: 'Surface row coordinates must be finite numbers.' };
        const rowTicks = members.map(m => m ? memberText(m) : '');
        const colTicks = cols.map(c => c.splitPath!.map(memberText).join(' — '));
        let x = rows.map((_, i) => i), xTicks: string[] | undefined = rowTicks;
        if (spaceRowsBy) {
            const along = expiryColumns(dataset.columns, spaceRowsBy);
            const at = rows.map(r => firstFinite(along.map(c => r.values[c.id])));
            const empty = at.indexOf(null);
            if (empty >= 0)
                return { ok: false, refused: true, message: `Can't space rows by ${label(spaceRowsBy)}: ${rowTicks[empty]} has no value.` };
            x = at as number[];
        } else if (members.every(m => typeof m?.value === 'number')) {
            x = members.map(m => m!.value as number);
            xTicks = undefined;
        }
        let y = cols.map((_, i) => i);
        if (spaceColumnsBy) {
            const down = expiryColumns(dataset.columns, spaceColumnsBy);
            const at = cols.map(c => { const match = down.find(d => splitKey(d) === splitKey(c)); return match ? firstFinite(rows.map(r => r.values[match.id])) : null; });
            const empty = at.indexOf(null);
            if (empty >= 0)
                return { ok: false, refused: true, message: `Can't space columns by ${label(spaceColumnsBy)}: ${colTicks[empty]} has no value.` };
            y = at as number[];
        }
        plots.push({ title, x, xTicks, y, yTicks: colTicks, colorKeys: cols.map(c => JSON.stringify(c.splitPath!.map(m => [m.categoryId ?? m.field, m.memberKey ?? pivotValueKey(m.value)]))),
            z: cols.map(c => rows.map(r => finite(r.values[c.id]))),
            text: cols.map((c, e) => rows.map((r, k) => [escape(rowTicks[k]), escape(colTicks[e]), `${escape(c.label)}: ${finite(r.values[c.id]) ?? 'Missing'}`].join('<br>'))) });
    }
    if (!plots.length)
        return { ok: false, refused: true, message: 'Surface needs at least two rows per plot.' };
    const groupColumn = dataset.columns.find(c => c.id === LABEL_FIELD);
    const revision = JSON.stringify(['surface', 'pivot', height, spaceRowsBy ?? null, spaceColumnsBy ?? null, measures]);
    return surfaceFigure(plots, escape(groupColumn ? groupColumn.label.split(' › ').at(-1) : ''), revision, theme);
}
/* Shared helper compatibility */
export { color, escape, list } from './figureHelpers';

/* surface helpers end */
