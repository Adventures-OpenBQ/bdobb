// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { selectedPartitions } from '../tableExecution/selection';
import type { CalculatedView, Revision } from '../tableExecution/types';
import type { WidgetDataset } from '../widgetData/types';

export type Membership = { filtered: Uint8Array; selected: Uint8Array };
export type SqlSnapshot = { revision: Revision; input: WidgetDataset; flags: Membership; presented?: WidgetDataset };

function ambiguous(): never {
  throw new Error('Unproven SQL detail membership');
}

/** Align by stable identity, independent of sort, collapse and delivery windows. */
export function membership(view: CalculatedView, input: WidgetDataset): Membership {
  const proof = view.detailMembership;
  if (!proof || proof.inputIds.length !== input.rows.length) ambiguous();
  const positions = new Map<string, number>();
  input.rows.forEach(({ id }, index) => {
    if (typeof id !== 'string' || !id || positions.has(id)) ambiguous();
    positions.set(id, index);
  });
  const remaining = new Set(positions.keys());
  for (const id of proof.inputIds) if (!remaining.delete(id)) ambiguous();

  const filtered = new Uint8Array(positions.size);
  const selected = new Uint8Array(positions.size);
  // A column-only analytical model has no selectable group. Its total is
  // decorative, but qualification still proves the underlying detail set.
  const model = view.analytical?.compiled.model;
  if (model?.enabled && !model.layout.rows.length && model.layout.columns.length) {
    const exclusions = view.selection.kind === 'allMatching' ? new Set(view.selection.excludedIds) : undefined;
    for (const id of proof.matches) {
      const index = positions.get(id);
      if (index === undefined) ambiguous();
      filtered[index] = 1;
      if (exclusions && !exclusions.has(id)) selected[index] = 1;
    }
    return { filtered, selected };
  }

  const chosen = selectedPartitions(view);
  const seen = new Set<string>();
  const grouped = view.selectionNamespace !== undefined;
  for (const { id } of view.selectionEligibleRows) {
    if (seen.has(id) || (grouped && positions.has(id))) ambiguous();
    seen.add(id);
    const contributors = grouped ? proof.partitions.get(id) : [id];
    if (!contributors) ambiguous();
    // Only a split-only aggregate can exist without any matching detail.
    if (!contributors.length && (proof.matches.size || view.groups.length || view.selectionEligibleRows.length !== 1)) ambiguous();
    for (const detail of contributors) {
      const index = positions.get(detail);
      if (index === undefined || !proof.matches.has(detail)) ambiguous();
      filtered[index] = 1;
      if (chosen.has(id)) selected[index] = 1;
    }
  }
  for (const id of proof.matches) {
    const index = positions.get(id);
    if (index === undefined || !filtered[index]) ambiguous();
  }
  return { filtered, selected };
}
