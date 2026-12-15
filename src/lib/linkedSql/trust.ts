// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import type { DashboardCard } from '../types';
import type { DatasetColumn } from '../widgetData/types';
import { parentIds, validateDefinition, type SqlDefinition } from './model';

export type Authority = {
  dashboardId: string; cardId: string; definition: SqlDefinition;
  upstreamIdentities: string[]; canReadAll: boolean; viewer: boolean;
  dependencies?: string[];
};
type Scope = { backend?: BackendScope; columns: DatasetColumn[]; complete: boolean; canRead: (field: string) => boolean };

/** Resolve only from current, acquired inputs. Never use the visible column projection. */
export function deriveAuthority(dashboardId: string, cardId: string, definition: SqlDefinition,
  viewer: boolean, cards: DashboardCard[], scope: (card: DashboardCard) => Scope | undefined): Authority {
  const byId = new Map(cards.map(card => [card.id, card]));
  const identities: string[] = [], seen = new Set<string>(), visiting = new Set([cardId]);
  let permitted = true;
  const visit = (id: string): boolean => {
    if (seen.has(id)) return true;
    const card = byId.get(id);
    if (!card || visiting.has(id) || card.managedSource || 'queryBinding' in card) return false;
    visiting.add(id);
    const input = scope(card);
    if (!input?.complete || !input.columns.length || !input.columns.every(c => input.canRead(c.id) === true)) permitted = false;
    if (!parentIds(card).every(visit)) return false;
    // Includes the binding and upstream SQL, independent of titles, filters and row revisions.
    identities.push(JSON.stringify([id, card.backendId, card.widgetId, card.params.file,
      card.linkedSource?.sourceWidgetId, card.linkedSql, input?.backend]));
    visiting.delete(id);
    seen.add(id);
    return true;
  };
  const sources = validateDefinition(definition, false).sources;
  const canReadAll = byId.size === cards.length && sources.every(s => 'sourceWidgetId' in s && visit(s.sourceWidgetId)) && permitted;
  return { dashboardId, cardId, definition, viewer, canReadAll, upstreamIdentities: identities, dependencies: [...seen] };
}

type Review = { published: boolean; cardId: string; generation: number; parents: Set<string> };
/** Purge only the listed publications. Cancel candidates by their pinned generation. */
type Listener = (publications: ReadonlySet<string>, generations: ReadonlySet<number>) => void;
const reviews = new Map<string, Map<string, Review>>();
const listeners = new Map<string, Set<Listener>>();
let generation = 0;
let session = 0;
// Only backend IDs and opaque generations enter request tags and review keys.
export type BackendScope = Readonly<{ backendId: string; generation: number; session: number }>;
const backendGenerations = new Map<string, number>();
const backendListeners = new Set<(backendId: string) => void>();
export function backendScope(backendId: string): BackendScope {
  return { backendId, generation: backendGenerations.get(backendId) ?? 0, session };
}
export function currentBackendScope(scope: BackendScope) {
  return scope.session === session && scope.generation === (backendGenerations.get(scope.backendId) ?? 0);
}
export function changeBackendScope(backendId: string) {
  backendGenerations.set(backendId, (backendGenerations.get(backendId) ?? 0) + 1);
  for (const listener of [...backendListeners]) {
    try { listener(backendId); }
    catch { console.error('BACKEND_SCOPE_LISTENER_FAILED'); }
  }
}
export function onBackendChange(listener: (backendId: string) => void) {
  backendListeners.add(listener);
  return () => backendListeners.delete(listener);
}

// Never reassign a cached object to the recipient's current authority.
const requestScopes = new WeakMap<object, BackendScope>();
export function tagBackendResult(data: unknown, scope: BackendScope) {
  if (data && typeof data === 'object' && !requestScopes.has(data)) requestScopes.set(data, scope);
}
export function backendResultScope(data: unknown) {
  return data && typeof data === 'object' ? requestScopes.get(data) : undefined;
}

export function endSqlSession() {
  ++session;
  revokeAll();
}

export function onRevoke(dashboardId: string, listener: Listener): () => void {
  const set = listeners.get(dashboardId) ?? new Set<Listener>();
  listeners.set(dashboardId, set);
  set.add(listener);
  return () => {
    set.delete(listener);
    if (!set.size) listeners.delete(dashboardId);
  };
}

function key(a: Authority) {
  return JSON.stringify([a.cardId, validateDefinition(a.definition, false), a.upstreamIdentities]);
}

function readable(a: Authority) {
  return a.canReadAll === true && a.upstreamIdentities.length > 0 && a.upstreamIdentities.every(Boolean);
}

export function grant(a: Authority, published = false): void {
  if (a.viewer !== false) throw new Error('Editor review required');
  if (!readable(a)) throw new Error('Linked SQL input access unavailable');
  const id = key(a);
  const entries = reviews.get(a.dashboardId) ?? new Map<string, Review>();
  const existing = entries.get(id);
  if (existing) {
    if (published) existing.published = true;
    return;
  }
  const parents = new Set(a.dependencies);
  for (const source of a.definition.sources) if ('sourceWidgetId' in source) parents.add(source.sourceWidgetId);
  entries.set(id, { published, cardId: a.cardId, generation: ++generation, parents });
  reviews.set(a.dashboardId, entries);
}

export function requireAccess(a: Authority): number {
  const review = reviews.get(a.dashboardId)?.get(key(a));
  if (!readable(a)) {
    if (review) invalidate(a.dashboardId, entry => entry === review);
    throw new Error('Linked SQL input access unavailable');
  }
  if (!review) throw new Error('Local linked SQL review required');
  return review.generation;
}

/** Successful editor Apply only. Superseded jobs are cancelled, but the new
 * publication replaces its predecessor without a transient blank view. */
export function commitReview(a: Authority): void {
  if (a.viewer !== false) throw new Error('Editor review required');
  requireAccess(a);
  const selected = reviews.get(a.dashboardId)!.get(key(a))!;
  selected.published = true;
  invalidate(a.dashboardId, entry => entry !== selected &&
    (entry.cardId === a.cardId || entry.parents.has(a.cardId)), a.cardId);
}

function invalidate(dashboardId: string | undefined, matches: (entry: Review) => boolean, replaced?: string) {
  const notifications: Array<() => void> = [];
  for (const [d, entries] of reviews) {
    if (dashboardId !== undefined && d !== dashboardId) continue;
    const publications = new Set<string>(), tokens = new Set<number>();
    let size: number;
    do {
      size = publications.size;
      for (const [id, entry] of entries) {
        if (!matches(entry) && ![...entry.parents].some(parent => publications.has(parent))) continue;
        entries.delete(id);
        tokens.add(entry.generation);
        if (entry.published && entry.cardId !== replaced) publications.add(entry.cardId);
      }
    } while (publications.size !== size);
    if (!entries.size) reviews.delete(d);
    if (!tokens.size) continue;
    for (const listener of listeners.get(d) ?? [])
      notifications.push(() => listener(new Set(publications), new Set(tokens)));
  }
  // Invalidate all dashboards before calling any owner, including reentrant listeners.
  for (const notify of notifications) {
    try { notify(); }
    catch { console.error('SQL_REVOCATION_LISTENER_FAILED'); }
  }
}

/** A stale applied binding cannot invalidate unrelated drafts on the same card. */
export function revokePublication(dashboardId: string, cardId: string): void {
  invalidate(dashboardId, entry => entry.published && entry.cardId === cardId);
}

export function revoke(cardId: string, dashboardId?: string): void {
  invalidate(dashboardId, entry => entry.cardId === cardId || entry.parents.has(cardId));
}

export function revokeAll(dashboardId?: string) {
  invalidate(dashboardId, () => true);
}
