// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTableView } from './useTableView';
import { adjacentPages, type PivotMotion } from './pivotPrefetch';
import { discoverHierarchy, indexBlock, lineRoles, type Hierarchy } from '../lib/pivotPresentation/window';
import { tableExecutionStore, type ViewState } from '../stores/tableExecutionStore';
import type { LocalWorkerExecutor, Revision, RowBlock, RowRequest, TotalResult } from '../lib/tableExecution/types';
export const TABLE_BLOCK_SIZE = 100;
export const TABLE_CACHE_BLOCKS = 12;
const key = (r: Revision | undefined) => JSON.stringify(r);
const blockKey = (r: Pick<RowRequest, "groupPath" | "offset">) => JSON.stringify([r.groupPath, r.offset]);
type PendingRead = { speculative: boolean; controller: AbortController; block?: RowBlock };
// The viewport can span many one-row sibling pages. Only off-screen
// pages compete for the fixed background budget.
function retainBlocks(blocks: RowBlock[], visible: ReadonlySet<string>) {
  let remaining = TABLE_CACHE_BLOCKS;
  const kept: RowBlock[] = [];
  for (let i = blocks.length - 1; i >= 0; i--) {
    if (visible.has(blockKey(blocks[i])) || remaining-- > 0) kept.push(blocks[i]);
  }
  return kept.length === blocks.length ? blocks : kept.reverse();
}
function trimPending(reads: Map<string, PendingRead>, visible: ReadonlySet<string>) {
  const background = [...reads.keys()].filter(id => !visible.has(id));
  for (const id of background.slice(0, -TABLE_CACHE_BLOCKS)) {
    reads.get(id)!.controller.abort();
    reads.delete(id);
  }
}
type Delivery = { identity: string; executor: LocalWorkerExecutor; revision: Revision };
type Snapshot = Delivery & { hierarchy: Hierarchy; view: ViewState; blocks: RowBlock[]; totals: TotalResult };
/** Joins schema, rows and totals before publishing, and fences every later delivery. */
// A newer view replaced this one mid-read; its own reads follow, so this is not an error.
const superseded = (e: unknown) => (e as { descriptor?: { code?: string } } | null)?.descriptor?.code === 'REVISION_MISMATCH';

export function useTableResult(dashboardId: string, widgetId: string, store = tableExecutionStore) {
  const current = useTableView(dashboardId, widgetId, store);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [failed, setFailed] = useState<Delivery>();
  const identity = JSON.stringify([dashboardId, widgetId]);
  const owner = current.active && store.readExecutor(dashboardId, widgetId);
  // An updating table can deliberately withhold its executor while the same
  // active revision stays on screen. A new review replaces both identities.
  const owns = (read: Delivery) => current.active && read.identity === identity &&
    (read.executor === owner || (current.stale && read.revision === current.active));
  const delivered = snapshot && owns(snapshot) ? snapshot : undefined;
  const error = failed && owns(failed) ? 'Could not load table rows' : undefined;
  // Drop invalid cache entries even if React batched revoke and reapproval
  // into one render and never observed an inactive view.
  useEffect(() => {
    if (snapshot && !delivered) setSnapshot(previous => previous === snapshot ? undefined : previous);
    if (failed && !error) setFailed(previous => previous === failed ? undefined : previous);
  }, [snapshot, delivered, failed, error]);
  const discovery = useRef<AbortController | undefined>(undefined);
  const generation = useRef(0);
  const visible = useRef(new Set<string>());
  const motion = useRef<PivotMotion | undefined>(undefined);
  const pending = useRef(new Map<string, PendingRead>());
  const snapshotRef = useRef(delivered); snapshotRef.current = delivered;
  const currentRef = useRef(current); currentRef.current = current;
  useEffect(() => {
    // A resolved read still coalesces requests until React publishes its block.
    for (const [id, read] of pending.current) {
      if (read.block && snapshot?.blocks.includes(read.block)) pending.current.delete(id);
    }
  }, [snapshot]);
  useEffect(() => {
    store.ensureTable(dashboardId, widgetId);
  }, [store, dashboardId, widgetId]);
  useEffect(() => {
    const pendingReads = pending.current;
    const version = ++generation.current;
    for (const read of pendingReads.values()) read.controller.abort();
    pendingReads.clear();
    motion.current = undefined;
    visible.current = new Set();
    const candidate = currentRef.current;
    const executor = store.readExecutor(dashboardId, widgetId);
    if (!candidate.active) { setSnapshot(undefined); setFailed(undefined); return; }
    if (!executor || !candidate.active || !candidate.ready || !["ready", "empty"].includes(candidate.status)) return;
    const controller = new AbortController(); const revision = candidate.active;
    const delivery = { identity, executor, revision };
    void Promise.all([
      executor.rows(revision, { groupPath: [], offset: 0, limit: TABLE_BLOCK_SIZE }, controller.signal),
      executor.totals(revision, controller.signal),
    ]).then(([block, totals]) => {
      if (version !== generation.current || controller.signal.aborted) return;
      if (key(block.revision) !== key(revision) || key(totals.revision) !== key(revision)) return;
      setFailed(undefined); setSnapshot({ ...delivery, hierarchy:indexBlock(block, {groups:new Map(), pages:new Set(), roles:lineRoles(candidate.ready?.inspection.definition.analytical)}), view: candidate, blocks: [block], totals });
    }).catch((e: unknown) => { if (!controller.signal.aborted && version === generation.current && !superseded(e)) setFailed(delivery); });
    return () => { controller.abort(); discovery.current?.abort(); for (const read of pendingReads.values()) read.controller.abort(); pendingReads.clear(); };
    // Model readiness is the publication trigger; status-only changes retain delivered rows.
  }, [store, dashboardId, widgetId, identity, current.ready?.revision, current.active]);
  // Bulk reads retain metadata only. Publish once, and discard the entire draft on a revision change.
  const discover = useCallback(async (depth: number) => {
    const old = snapshotRef.current;
    const revision = old?.view.active;
    const executor = store.readExecutor(dashboardId, widgetId);
    if (!old?.view.ready || !revision || !executor || old.executor !== executor || old.identity !== JSON.stringify([dashboardId, widgetId])) return;
    const controller = new AbortController();
    discovery.current?.abort();
    discovery.current = controller;
    const current = () => !controller.signal.aborted && store.readExecutor(dashboardId, widgetId) === executor && key(store.readView(dashboardId, widgetId).active) === key(revision);
    if (!current()) return;
    try {
      const tree = await discoverHierarchy(old.hierarchy, old.view.ready.topLevelCount, depth, TABLE_BLOCK_SIZE, async (request, positions) => {
        const block = await executor.rows(revision, request, controller.signal, 'headings', positions);
        if (!current() || key(block.revision) !== key(revision)) throw new Error('Table revision changed');
        return block;
      });
      if (!current()) return;
      if (tree !== old.hierarchy) setSnapshot(s => s?.view.active === revision ? {...s, hierarchy:tree} : s);
      return tree.groups.keys();
    } catch (error) {
      if (current() && !superseded(error)) throw error;
    }
  }, [store, dashboardId, widgetId]);
  const requestRows = useCallback((request: RowRequest, speculative = false) => {
    const old = snapshotRef.current; const executor = store.readExecutor(dashboardId, widgetId);
    if (!old?.view.active || old.identity !== identity || !executor || old.executor !== executor || key(old.view.active) !== key(store.readView(dashboardId, widgetId).active)) return;
    const bounded = { ...request, limit: Math.min(TABLE_BLOCK_SIZE, request.limit) };
    const id = blockKey(bounded);
    const covers = (block: RowBlock) => block.rows.length >= Math.min(bounded.limit, block.siblingCount - block.offset);
    const inFlight = pending.current.get(id);
    if (inFlight && !speculative) inFlight.speculative = false;
    if ((inFlight && (!inFlight.block || covers(inFlight.block))) || old.blocks.some(b => blockKey(b) === id && covers(b))) return;
    const controller = new AbortController(), read: PendingRead = { controller, speculative }; pending.current.set(id, read);
    trimPending(pending.current, visible.current);
    const version = generation.current; const revision = old.view.active;
    void executor.rows(revision, bounded, controller.signal).then(block => {
      if (controller.signal.aborted || version !== generation.current || key(block.revision) !== key(revision)) return;
      read.block = block;
      if (!read.speculative) setFailed(undefined);
      setSnapshot(s => !controller.signal.aborted && version === generation.current && s?.executor === executor && s.identity === old.identity && key(s.view.active) === key(revision) ? { ...s, hierarchy:indexBlock(block, s.hierarchy), blocks: retainBlocks([...s.blocks.filter(b => blockKey(b) !== id), block], visible.current) } : s);
    }).catch((e: unknown) => { if (!read.speculative && !controller.signal.aborted && version === generation.current && !superseded(e)) setFailed({ identity, executor, revision }); }).finally(() => { if (!read.block && pending.current.get(id) === read) pending.current.delete(id); });
  }, [store, dashboardId, widgetId, identity]);
  const requestVisible = useCallback((requests: RowRequest[], scrollTop?: number) => {
    const pages = new Map(requests.map(request => [blockKey(request), request]));
    const previous = visible.current;
    if (previous.size !== pages.size || [...previous].some(id => !pages.has(id))) {
      const next = new Set(pages.keys());
      visible.current = next;
      trimPending(pending.current, next);
      setSnapshot(old => {
        if (!old) return old;
        const blocks = retainBlocks(old.blocks, next);
        return blocks === old.blocks ? old : {...old, blocks};
      });
    }
    const targets = new Map<string, RowRequest>();
    if (scrollTop !== undefined) {
      const now = performance.now();
      const state = motion.current ??= { top: scrollTop, time: now, direction: 1, streak: 0 };
      const count = snapshotRef.current?.view.ready?.topLevelCount ?? 0;
      for (const page of adjacentPages(state, scrollTop, now, [...pages.values()], count, TABLE_BLOCK_SIZE)) {
        targets.set(blockKey(page), page);
      }
    } else {
      motion.current = undefined;
    }
    // Promote a pending prefetch when it enters the viewport. Only cancel
    // speculative work, leaving explicit reads and completed cache entries intact.
    for (const [id, read] of pending.current) {
      if (!read.speculative || read.block) continue;
      if (pages.has(id)) read.speculative = false;
      else if (!targets.has(id)) {
        pending.current.delete(id);
        read.controller.abort();
      }
    }
    for (const request of pages.values()) requestRows(request);
    for (const target of targets.values()) requestRows(target, true);
  }, [requestRows]);
  const ready = delivered?.view.active === current.active && delivered?.view.ready?.revision === current.ready?.revision ? current.ready : delivered?.view.ready;
  useEffect(() => {
    if (!delivered || delivered.view.ready === ready) return;
    // Retain metadata with the delivered result too: a later result's pending
    // join must keep the latest widths, not fall back to the original metadata.
    setSnapshot(previous => previous?.view === delivered.view ? { ...previous, view: { ...previous.view, ready } } : previous);
  }, [delivered, ready]);
  const view = delivered ? { ...delivered.view, definition: current.definition, selection: current.selection,
    ready,
    status: current.error ? current.status : key(delivered.view.active) !== key(current.active) || current.status === 'updating' ? 'updating' as const : current.status,
    stale: current.stale, error: current.error ?? error } : { ...current, ready: undefined, active: undefined, error: current.error ?? error };
  return { view, hierarchy:delivered?.hierarchy, blocks: delivered?.blocks ?? [], totals: delivered?.totals, discover, requestRows, requestVisible };
}
