// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import type {MapTable} from "./model";

export function renderMapTable(data: MapTable): HTMLElement {
  const region = document.createElement("div");
  region.className = "bdobb-maps-table";
  region.tabIndex = 0;
  region.setAttribute("role","region");
  region.setAttribute("aria-label",data.title || "Map data");
  const table = document.createElement("table");
  if (data.title) table.createCaption().textContent = data.title;
  const headings = table.createTHead().insertRow();
  for (const heading of data.headers) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = heading;
    headings.append(th);
  }
  const body = table.createTBody();
  for (const cells of data.rows) {
    const row = body.insertRow();
    for (const value of cells) row.insertCell().textContent = value == null ? "" : String(value);
  }
  region.append(table);
  return region;
}
