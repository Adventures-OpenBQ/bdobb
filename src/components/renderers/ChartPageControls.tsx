// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { useEffect, useRef, type RefObject } from 'react';
import './ChartPageControls.css';

interface Props {
  label: string;
  members: string[];
  index: number;
  onChange: (index: number) => void;
  plotRef: RefObject<HTMLDivElement | null>;
}

function interactive(target: EventTarget | null) {
  return target instanceof Element && target.closest('button, input, a, select, textarea, [contenteditable], .modebar');
}

export function ChartPageControls({label, members, index, onChange, plotRef}: Props) {
  const last = members.length - 1;
  const wheel = useRef({delta: 0, at: -Infinity, until: -Infinity});

  useEffect(() => {
    const plot = plotRef.current;
    if (!plot || last < 1 || index < 0) return;
    const focus = (event: MouseEvent) => {
      if (!interactive(event.target)) plot.focus({preventScroll: true});
    };
    const advance = (step: number) => {
      const next = index + step;
      if (next >= 0 && next <= last) onChange(next);
    };
    const key = (event: KeyboardEvent) => {
      if (event.target !== plot || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      event.stopPropagation();
      advance(event.key === 'ArrowLeft' ? -1 : 1);
    };

    // Capture before Plotly handles wheel as zoom. Leave surrounding dashboard
    // scroll and trackpad pinch alone until the user focuses the plot.
    const scroll = (event: WheelEvent) => {
      if (plot.ownerDocument.activeElement !== plot || interactive(event.target) ||
          event.altKey || event.metaKey || event.ctrlKey || event.shiftKey ||
          Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      const now = performance.now();
      const state = wheel.current;
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 48 : 1);
      if (now >= state.until && (delta < 0 ? index <= 0 : index >= last)) return;
      event.preventDefault();
      event.stopPropagation();
      if (now < state.until) return;
      if (now - state.at > 150 || state.delta * delta < 0) state.delta = 0;
      state.at = now;
      state.delta += delta;
      if (Math.abs(state.delta) >= 48) {
        state.delta = 0;
        state.until = now + 220;
        advance(Math.sign(delta));
      }
    };

    let start: Touch | undefined;
    const touchStart = (event: TouchEvent) => {
      start = event.touches.length === 1 && !interactive(event.target) ? event.touches[0] : undefined;
    };
    const touchEnd = (event: TouchEvent) => {
      const origin = start;
      start = undefined;
      const end = event.changedTouches[0];
      if (!origin || !end || end.identifier !== origin.identifier || event.touches.length) return;
      const dx = end.clientX - origin.clientX;
      if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(end.clientY - origin.clientY) * 1.5)
        advance(dx < 0 ? 1 : -1);
    };
    const controller = new AbortController();
    const capture = {capture: true, signal: controller.signal};
    plot.addEventListener('click', focus, capture);
    plot.addEventListener('keydown', key, capture);
    plot.addEventListener('wheel', scroll, {...capture, passive: false});
    plot.addEventListener('touchstart', touchStart, capture);
    plot.addEventListener('touchend', touchEnd, capture);
    return () => controller.abort();
  }, [index, last, onChange, plotRef]);

  if (last < 0) return null;
  return <div className="chart-page-controls" role="group" aria-label={`Page by ${label}`}
      title="Click the chart to page with the wheel or arrow keys. Swipe horizontally on touch screens.">
    <span className="chart-page-label">{label}</span>
    <button className="card-action" type="button" aria-label="Previous page" disabled={index <= 0}
      onClick={() => onChange(index - 1)}>‹</button>
    <select className="card-action" aria-label="Page member" value={index}
      onChange={event => onChange(Number(event.target.value))}>
      {index < 0 && <option disabled value={-1}>Unavailable</option>}
      {members.map((member, i) => <option key={i} value={i}>{member}</option>)}
    </select>
    <button className="card-action" type="button" aria-label="Next page" disabled={index >= last}
      onClick={() => onChange(index + 1)}>›</button>
    <input type="range" aria-label={`${label} page`} aria-valuetext={members[index] ?? 'Unavailable'} min={0} max={last}
      disabled={last === 0 || index < 0} value={Math.max(0, index)} onChange={event => onChange(event.target.valueAsNumber)} />
    <span aria-live="polite" aria-atomic="true">{index < 0 ? '–' : index + 1} / {members.length}</span>
  </div>;
}
