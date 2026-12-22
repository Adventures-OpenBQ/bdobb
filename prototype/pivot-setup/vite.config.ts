// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// PROTOTYPE - throwaway. Standalone so it never touches the app's build or WASM hook.
import { readFileSync } from "node:fs";
import { marked } from "marked";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/** Renders PROPOSALS.md into proposals.html. Links to the live prototype become relative, so they also work in previews. */
const proposals = (): Plugin => ({
  name: "proposals",
  transformIndexHtml: html => html.includes("<!--proposals-->") ? html.replace("<!--proposals-->", () =>
    (marked.parse(readFileSync(new URL("./PROPOSALS.md", import.meta.url), "utf8"), { breaks: true }) as string)
      .replaceAll("https://pivot-setup-proto.pplx.app/?", "./index.html?")
      .replaceAll("<table>", '<div class="doc-table" role="region" aria-label="Comparison table" tabindex="0"><table>').replaceAll("</table>", "</table></div>")) : html,
});
export default defineConfig({ base: "./", plugins: [react(), proposals()], server: { fs: { allow: ["../.."] } }, build: { rollupOptions: { input: ["index.html", "proposals.html"] } } });
