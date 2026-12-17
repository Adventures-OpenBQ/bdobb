// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

/** Standalone so Playwright can serialize this probe into the page. */
export function readPivotIdleContrast(el: Element): number | null {
  const card = el.closest('.widget-card');
  if (!el.isConnected || !card) return null;
  const style = getComputedStyle(el);
  const bg = getComputedStyle(card).backgroundColor;
  const luminance = (color: string) => {
    const rgb = color.match(/[\d.]+/g)!.slice(0, 3).map(Number).map(v => v / 255)
      .map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
    return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
  };
  const a = luminance(style.color), b = luminance(bg);
  return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
}
