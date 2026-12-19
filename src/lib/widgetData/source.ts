// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import type { WidgetDataset } from './types';
/** Acquisition only: definitions and calculated output belong to the executor. */
export type AcquiredData = {
  kind: 'file';
  name: string;
  bytes: Uint8Array;
  /** The card's chosen year-end backend asked for these reporters (absent: none chosen; rows stay as reported). */
  yearEnds?: (symbols: string[]) => Promise<Record<string, number | null>>;
} | {
  kind: 'dataset';
  dataset: WidgetDataset;
};
/** A trusted adapter fills an empty reservation without exposing a URL or path to the dashboard. */
export type NativeCsvInput = {
  metadata: Omit<WidgetDataset, 'rows'>;
  size: number;
  revalidate?: boolean;
  load(handle: string, headers: string[], signal: AbortSignal, previous?: string): Promise<number>;
};
export interface SourceAdapter {
  nativeCsv?: NativeCsvInput;
  acquire(signal: AbortSignal): Promise<AcquiredData>;
}
