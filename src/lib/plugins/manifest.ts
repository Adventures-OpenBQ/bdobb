// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// Reads a plugin.json (untrusted JSON) into the shapes the host uses. Hand-written; every problem is collected as a readable string.
import { DELEGATED_TYPES, RENDERED_TYPES } from "../widgetTypes";
import type { Schema } from "./definition";

export type TraitBinding = { bind: string; access: "read" | "readwrite" };
export type SettingsProperty = {
  type?: "string" | "number" | "integer" | "boolean";
  enum?: (string | number | boolean)[];
  title?: string;
  description?: string;
  default?: unknown;
  minimum?: number;
  maximum?: number;
};
export type SettingsSchema = { properties: Record<string, SettingsProperty>; required?: string[] };
export type PluginHandle = { type: string; definition?: Schema };
export type PluginWidgetDef = {
  id: string;
  name: string;
  description: string;
  category?: string;
  handles: PluginHandle[];
  permissions: string[];
  /** Backend routes the widget may call with core:backend:call (upstream widget.server.routes). */
  routes?: string[];
  settings?: { schema: SettingsSchema; defaults: Record<string, unknown> };
  model?: { traits: Record<string, TraitBinding> };
  params: unknown[];
  grid: { w: number; h: number; minW?: number; minH?: number };
  exports?: never;
};
export type InstalledPlugin = {
  id: string;
  version: string;
  name: string;
  description: string;
  entry: { module: string; styles: string[] };
  files: Record<string, { size: number; sha256: string }>;
  digest: string;
  csp: Record<string, string[]>;
  publisher?: { name: string; url?: string };
  /** FINOS's `sha256-<base64url>` over every file but plugin.json; checked against the files when present. */
  checksum?: string;
  widgets: PluginWidgetDef[];
};
export type ResolvedPluginWidget = { plugin: InstalledPlugin; widget: PluginWidgetDef };
export type ManifestResult = { ok: true; plugin: Omit<InstalledPlugin, "files" | "digest"> } | { ok: false; errors: string[] };

const PLUGIN_ID = /^[a-z][a-z0-9-]{1,47}$/;
const VERSION = /^\d+\.\d+\.\d+$/;
const CHECKSUM = /^sha256-[A-Za-z0-9_-]{43}$/;
const PUBLISHER_URL = /^https:\/\/\S{1,200}$/;
// Upstream VIZ_TYPE_PATTERN allows "_" (live_chart); the 48-character bound is this host's own, kept for installed add-ins.
const VIZ_TYPE = /^[a-z][a-z0-9_-]{0,47}$/;
// Upstream route and data source ids (manifest.py RouteSpec / DataSource), and its schema_lint size cap.
const ROUTE_ID = /^[a-z][a-z0-9-]{0,47}$/;
const MAX_DEFINITION_BYTES = 64 * 1024;
const MAX_SENTENCE = 300;
// Widget id, trait bind length and settings property names follow the upstream host schema (host/types.ts) and the settings paragraph of package-and-manifest.
const WIDGET_ID = /^[a-z][a-z0-9_-]{0,47}$/;
const SETTING_NAME = /^[A-Za-z0-9_]+$/;
const MAX_BIND = 80;
const SKILL_SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const TOP_KEYS = new Set([
  "manifestVersion", "id", "version", "name", "description", "publisher", "icon", "host", "checksum",
  "entry", "csp", "cspNotes", "secrets", "dataSources", "identity", "server", "adminSettings", "contributes",
]);
const SETTING_TYPES = new Set(["string", "number", "integer", "boolean"]);

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isStrArray = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr);

function readSettings(v: unknown, at: string, errs: string[]): PluginWidgetDef["settings"] {
  if (!isObj(v)) { errs.push(`${at} must be an object`); return undefined; }
  const schema = v.schema === undefined ? {} : v.schema;
  const defaults = v.defaults === undefined ? {} : v.defaults;
  if (!isObj(schema)) errs.push(`${at}.schema must be an object`);
  if (!isObj(defaults)) errs.push(`${at}.defaults must be an object`);
  if (!isObj(schema) || !isObj(defaults)) return undefined;
  const rawProps = schema.properties === undefined ? {} : schema.properties;
  if (!isObj(rawProps)) { errs.push(`${at}.schema.properties must be an object`); return undefined; }
  for (const [name, p] of Object.entries(rawProps)) {
    if (!SETTING_NAME.test(name)) errs.push(`${at}.schema.properties has an invalid name "${name}"`);
    if (!isObj(p)) { errs.push(`${at}.schema.properties.${name} must be an object`); continue; }
    if (p.type !== undefined && !(isStr(p.type) && SETTING_TYPES.has(p.type))) errs.push(`${at}.schema.properties.${name}.type must be string, number, integer or boolean`);
    if (p.enum !== undefined && !(Array.isArray(p.enum) && p.enum.every((e) => isStr(e) || isNum(e) || typeof e === "boolean"))) errs.push(`${at}.schema.properties.${name}.enum must be an array of strings, numbers or booleans`);
    for (const k of ["title", "description"]) if (p[k] !== undefined && !isStr(p[k])) errs.push(`${at}.schema.properties.${name}.${k} must be a string`);
    for (const k of ["minimum", "maximum"]) if (p[k] !== undefined && !isNum(p[k])) errs.push(`${at}.schema.properties.${name}.${k} must be a number`);
  }
  if (schema.required !== undefined && !isStrArray(schema.required)) errs.push(`${at}.schema.required must be an array of strings`);
  return { schema: { ...schema, properties: rawProps } as SettingsSchema, defaults };
}

// The handle's definition schema; its keywords are checked when a value is validated (definition.ts), so here only its shape and size.
function readDefinition(v: unknown, at: string, errs: string[]): Schema | undefined {
  if (v === undefined || v === null) return undefined;
  if (!isObj(v) || (v.type !== "object" && !isObj(v.properties))) { errs.push(`${at} must be an object schema`); return undefined; }
  if (JSON.stringify(v).length > MAX_DEFINITION_BYTES) { errs.push(`${at} must be at most 64 KiB`); return undefined; }
  return v;
}

function readWidget(w: unknown, at: string, errs: string[], backendRoutes: ReadonlySet<string>): PluginWidgetDef | null {
  if (!isObj(w)) { errs.push(`${at} must be an object`); return null; }
  const before = errs.length;
  if (!isStr(w.id) || !WIDGET_ID.test(w.id)) errs.push(`${at}.id must match ${WIDGET_ID}`);
  if (!isStr(w.name)) errs.push(`${at}.name must be a string`);
  if (w.description !== undefined && !isStr(w.description)) errs.push(`${at}.description must be a string`);
  if (w.category != null && !isStr(w.category)) errs.push(`${at}.category must be a string`);
  if ("exports" in w) errs.push(`${at}.exports is not supported`);

  const handles: PluginHandle[] = [];
  if (w.handles !== undefined && !Array.isArray(w.handles)) errs.push(`${at}.handles must be an array`);
  else (w.handles ?? []).forEach((h: unknown, i: number) => {
    const t = isObj(h) ? h.type : undefined;
    if (!isStr(t) || !VIZ_TYPE.test(t)) return void errs.push(`${at}.handles[${i}].type must match ${VIZ_TYPE}`);
    if (RENDERED_TYPES.has(t) && !DELEGATED_TYPES.has(t)) return void errs.push(`${at}.handles[${i}].type "${t}" is a built-in type`);
    const definition = readDefinition((h as Obj).definition, `${at}.handles[${i}].definition`, errs);
    handles.push({ type: t, ...(definition && { definition }) });
  });

  let routes: string[] | undefined;
  if (w.server != null) {
    const r = isObj(w.server) ? (w.server.routes ?? []) : undefined;
    if (!isStrArray(r)) errs.push(`${at}.server.routes must be an array of route ids`);
    else {
      for (const id of r) if (!backendRoutes.has(id)) errs.push(`${at}.server.routes names "${id}", which server.backend does not declare`);
      if (r.length) routes = r;
    }
  }

  if (!isStrArray(w.permissions)) errs.push(`${at}.permissions must be an array of strings`);

  let model: PluginWidgetDef["model"];
  if (w.model != null) {
    const traits = isObj(w.model) && (w.model.traits === undefined || isObj(w.model.traits)) ? (w.model.traits ?? {}) as Obj : null;
    if (!traits) errs.push(`${at}.model.traits must be an object`);
    else {
      const out: Record<string, TraitBinding> = {};
      for (const [name, b] of Object.entries(traits)) {
        const access = isObj(b) ? (b.access ?? "read") : undefined;
        if (!isObj(b) || !isStr(b.bind) || b.bind.length > MAX_BIND) errs.push(`${at}.model.traits.${name}.bind must be a string of at most ${MAX_BIND} characters`);
        else if (access !== "read" && access !== "readwrite") errs.push(`${at}.model.traits.${name}.access must be "read" or "readwrite"`);
        else out[name] = { bind: b.bind, access };
      }
      model = { traits: out };
    }
  }

  const settings = w.settings != null ? readSettings(w.settings, `${at}.settings`, errs) : undefined;

  if (w.params !== undefined && !Array.isArray(w.params)) errs.push(`${at}.params must be an array`);

  let grid: PluginWidgetDef["grid"] = { w: 20, h: 12 }; // upstream default when the manifest omits grid
  if (w.grid !== undefined) {
    const g = w.grid;
    if (!isObj(g) || !isNum(g.w) || !isNum(g.h) || (g.minW != null && !isNum(g.minW)) || (g.minH != null && !isNum(g.minH))) errs.push(`${at}.grid must be { w, h, minW?, minH? } of numbers`);
    else grid = { w: g.w, h: g.h, ...(g.minW != null && { minW: g.minW as number }), ...(g.minH != null && { minH: g.minH as number }) };
  }

  if (isObj(w.artifact) && isStr(w.artifact.description) && w.artifact.description.length > 300) errs.push(`${at}.artifact.description must be at most 300 characters`);

  if (errs.length > before) return null;
  return {
    id: w.id as string,
    name: w.name as string,
    description: (w.description as string | undefined) ?? "",
    ...(isStr(w.category) && { category: w.category }),
    handles,
    permissions: w.permissions as string[],
    ...(routes && { routes }),
    ...(settings && { settings }),
    ...(model && { model }),
    params: (w.params as unknown[] | undefined) ?? [],
    grid,
  };
}

export function readManifest(json: unknown, fallbackVersion?: string): ManifestResult {
  const errs: string[] = [];
  if (!isObj(json)) return { ok: false, errors: ["manifest must be a JSON object"] };

  if ("signatures" in json) errs.push("signatures are not supported by this host");
  for (const k of Object.keys(json)) if (k !== "signatures" && !TOP_KEYS.has(k)) errs.push(`unknown top-level key "${k}"`);

  if (json.manifestVersion !== 1) errs.push("manifestVersion must be 1");
  if (!isObj(json.host)) errs.push("host must be an object");
  else {
    if (json.host.api !== 1) errs.push("host.api must be 1");
    if (json.host.afm !== "0.11") errs.push('host.afm must be "0.11"');
  }
  if (!isStr(json.id) || !PLUGIN_ID.test(json.id)) errs.push(`id must match ${PLUGIN_ID}`);

  const version = json.version !== undefined ? json.version : fallbackVersion;
  if (version === undefined) errs.push("version is missing and no fallback version was given");
  else if (!isStr(version) || !VERSION.test(version)) errs.push(`version must match ${VERSION}`);

  if (!isStr(json.name)) errs.push("name must be a string");
  if (json.description !== undefined && !isStr(json.description)) errs.push("description must be a string");

  const pub = json.publisher;
  if (pub !== undefined && !(isObj(pub) && isStr(pub.name) && pub.name.length >= 1 && pub.name.length <= 100 && (pub.url === undefined || (isStr(pub.url) && PUBLISHER_URL.test(pub.url)))))
    errs.push("publisher must be { name: 1 to 100 characters, url?: an https URL }");
  if (json.checksum !== undefined && !(isStr(json.checksum) && CHECKSUM.test(json.checksum))) errs.push(`checksum must match ${CHECKSUM}`);

  // Declared for review (upstream DataSource); this host shows nothing from them but refuses a malformed list.
  if (json.dataSources !== undefined && !(Array.isArray(json.dataSources) && json.dataSources.every((d) =>
    isObj(d) && isStr(d.id) && ROUTE_ID.test(d.id) && isStr(d.purpose) && d.purpose.length <= MAX_SENTENCE)))
    errs.push(`dataSources must be an array of { id, purpose: at most ${MAX_SENTENCE} characters }`);

  // Only the route ids are kept: this host answers routes itself (commands.ts), it runs no plugin backend.
  const backendRoutes = new Set<string>();
  if (json.server !== undefined) {
    const backend = isObj(json.server) ? json.server.backend : undefined;
    if (!isObj(json.server) || (backend !== undefined && !(isObj(backend) && backend.protocol === 1 && Array.isArray(backend.routes ?? []))))
      errs.push("server must be { backend?: { protocol: 1, routes: [...] } }");
    else if (isObj(backend)) (backend.routes as unknown[] ?? []).forEach((r, i) => {
      if (!isObj(r) || !isStr(r.id) || !ROUTE_ID.test(r.id)) errs.push(`server.backend.routes[${i}].id must match ${ROUTE_ID}`);
      else backendRoutes.add(r.id);
    });
  }

  const entry = json.entry;
  if (!isObj(entry) || !isStr(entry.module) || (entry.styles !== undefined && !isStrArray(entry.styles))) errs.push("entry must be { module: string, styles?: string[] }");

  let csp: Record<string, string[]> = {};
  if (json.csp !== undefined) {
    if (!isObj(json.csp) || !Object.values(json.csp).every(isStrArray)) errs.push("csp must map directive names to arrays of strings");
    else csp = json.csp as Record<string, string[]>;
  }

  const widgets: PluginWidgetDef[] = [];
  const c = json.contributes;
  if (!isObj(c)) errs.push("contributes must be an object");
  else {
    if (!Array.isArray(c.widgets)) errs.push("contributes.widgets must be an array");
    else {
      const seen = new Set<string>();
      c.widgets.forEach((raw: unknown, i: number) => {
        const w = readWidget(raw, `contributes.widgets[${i}]`, errs, backendRoutes);
        if (!w) return;
        if (seen.has(w.id)) errs.push(`contributes.widgets[${i}].id "${w.id}" is duplicated`);
        seen.add(w.id);
        widgets.push(w);
      });
    }
    if (c.skills !== undefined) {
      if (!Array.isArray(c.skills)) errs.push("contributes.skills must be an array");
      else c.skills.forEach((s: unknown, i: number) => {
        const at = `contributes.skills[${i}]`;
        if (!isObj(s)) return void errs.push(`${at} must be an object`);
        if (!isStr(s.slug) || s.slug.length < 2 || s.slug.length > 50 || !SKILL_SLUG.test(s.slug)) errs.push(`${at}.slug must be 2 to 50 lowercase letters, digits and single hyphens`);
        if (!isStr(s.description) || s.description.length > 300) errs.push(`${at}.description must be a string of at most 300 characters`);
        if (!isStr(s.file)) errs.push(`${at}.file must be a string`);
      });
    }
  }

  if (errs.length > 0) return { ok: false, errors: errs };
  const e = entry as { module: string; styles?: string[] };
  return {
    ok: true,
    plugin: {
      id: json.id as string,
      version: version as string,
      name: json.name as string,
      description: (json.description as string | undefined) ?? "",
      entry: { module: e.module, styles: e.styles ?? [] },
      csp,
      ...(pub !== undefined && { publisher: pub as { name: string; url?: string } }),
      ...(json.checksum !== undefined && { checksum: json.checksum as string }),
      widgets,
    },
  };
}
