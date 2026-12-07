// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { useMemo } from "react";
import { agGridToTable, type AgGridTable } from "../lib/agGrid";
import { AG_GRID_TYPES } from "../lib/builtins";
import type { TableSpec, WidgetDef } from "../lib/types";

/**
 * Translate an AG Grid widget response (the two AG_GRID_TYPES) into BDOBB rows
 * and a TableSpec, once and memoised, so every consumer of a card's data -- the
 * mounted WidgetCard and the headless BackendSourceRunner that feeds an off-tab
 * linked source -- hands the worker, exports and linked children the TRANSLATED
 * rows, not the AG envelope. For a non-AG widget `ag` is null and the payload
 * passes through unchanged; for an AG response that cannot be mapped `ag` is
 * null and `agOk` is false, which callers treat as "feed nothing, show raw".
 */
export function useAgTranslation(
  widget: WidgetDef | undefined,
  payload: unknown,
): { ag: AgGridTable | null; agOk: boolean; data: unknown; tableSpec: TableSpec | undefined } {
  const ag = useMemo(
    () => (AG_GRID_TYPES.has(widget?.type ?? "") ? agGridToTable(payload, widget?.agGridData) : null),
    [widget?.type, payload, widget?.agGridData],
  );
  const agOk = !AG_GRID_TYPES.has(widget?.type ?? "") || ag !== null;
  return { ag, agOk, data: ag ? ag.rows : payload, tableSpec: ag ? ag.table : widget?.table };
}
