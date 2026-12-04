// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
export type RecordValue = Record<string, unknown>;
export type Geometry = { type: string; coordinates?: unknown; geometries?: Geometry[] };
export type MapFeature = { id: string; geometry: Geometry | null; properties: RecordValue; display: RecordValue; location?: RecordValue; time?: unknown };
export type MapLayer = {
  id: string; kind: string; name: string; visible: boolean; opacity: number; valueLabel?: string; pointColor?: string;
  valueDomain?: [number,number]; features: MapFeature[]; regions?: { set: string; items: RecordValue[]; within?: unknown }; flows?: RecordValue[]; source?: string;
};
export type MapTable = {title?:string; headers:string[]; rows:(string|number|null)[][]};
export type MapDescription = {
  table?: MapTable;
  stateInsets?: boolean;
  title?: string; layers: MapLayer[]; sources: RecordValue[]; basemap?: string;
  view: RecordValue; timeline?: { field: string; values: (string | number)[] };
  file?: { format: string; data: string };
};
