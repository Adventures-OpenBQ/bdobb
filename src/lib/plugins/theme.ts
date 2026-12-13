// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { CARD_BG, GRID, TEXT } from "../chartShapes";

/** FINOS theme trait. React can deliver the mode before App stamps it on the document. */
export function pluginTheme(mode: "dark" | "light") {
  const font = getComputedStyle(document.body).fontFamily;
  return { mode, tokens: {
    background: mode === "light" ? "#eef1f5" : "#12161d",
    card: CARD_BG[mode], "card-foreground": TEXT[mode], foreground: TEXT[mode],
    border: GRID[mode], accent: mode === "light" ? "#16a67f" : "#22c99b",
    ...(font && font.length <= 200 ? { "font-family": font } : {}),
  } };
}
