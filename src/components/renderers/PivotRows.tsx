// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import type { ComponentPropsWithRef } from "react";
import type { NodeMeta, Role, Style } from "../../lib/pivotPresentation/policy";

// Windowed rows already passed the visibility policy. Their depth suffices for painting.
export function PivotRow({ meta, styleConfig, ...props }: ComponentPropsWithRef<"tr"> & {
  meta: NodeMeta | { role: Role; depth: number };
  styleConfig?: Style;
}) {
  const depth = "parents" in meta ? meta.parents.length : meta.depth;
  return <tr {...props} data-role={meta.role} data-depth={depth}
    data-lines={styleConfig?.lines} data-bold={styleConfig?.bold} data-indent={styleConfig?.indent}
    style={styleConfig ? { ...props.style, "--pivot-indent": `${styleConfig.indent ? depth * 16 : 0}px` } as React.CSSProperties : props.style} />;
}

export function PivotCell({ roleKind, ...props }: ComponentPropsWithRef<"td"> & { roleKind: Role }) {
  return <td {...props} data-role={roleKind} />;
}

export function GroupToggle({ open, label, onToggle, section, left, disabled }: {
  open: boolean;
  label: string;
  onToggle: () => void;
  section?: "statement" | "template";
  left?: number;
  disabled?: boolean;
}) {
  const arrow = open ? "▾" : "▸";
  const caption = <span className="statement-section-label" style={{ left }}>
    {!disabled && <span aria-hidden="true">{arrow} </span>}{label}
  </span>;
  if (disabled) return section ? <div className="statement-caption">{caption}</div> : <></>;
  return <button type="button" className="pivot-fold" aria-expanded={open}
    aria-label={section === "statement" ? undefined : `${open ? "Collapse" : "Expand"} ${label}`}
    onClick={event => { event.stopPropagation(); onToggle(); }}>
    {section ? caption : arrow}
  </button>;
}
