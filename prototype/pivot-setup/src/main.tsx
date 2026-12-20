// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// PROTOTYPE - throwaway. See prototype/pivot-setup/README.md.
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { loadData } from "./model";
import "./proto.css";

loadData().then(() => createRoot(document.getElementById("root")!).render(<App />), (e: unknown) => {
  document.getElementById("root")!.textContent = `Could not load the Superstore sample: ${String(e)}`;
});
