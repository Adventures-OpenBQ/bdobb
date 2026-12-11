// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { useCallback, useEffect, useRef } from "react";

/** A hidden page gets no frames; past this many waiting items they are applied at once, so the wait stays bounded. */
const MAX_WAITING = 200;

/**
 * Returns `add`: items added between two frames reach `apply` together, in
 * arrival order, on the next frame. A socket that sends a burst as one message
 * per row then costs one state update, not one per message.
 */
export function useFrameBatch<T>(apply: (items: T[]) => void): ((item: T) => void) & { flush: () => void } {
  const latest = useRef(apply);
  latest.current = apply;
  const waiting = useRef<T[]>([]);
  const frame = useRef(0);
  const flush = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    const items = waiting.current;
    waiting.current = [];
    if (items.length > 0) latest.current(items);
  }, []);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const add = useCallback(
    (item: T) => {
      waiting.current.push(item);
      if (waiting.current.length >= MAX_WAITING) flush();
      else frame.current ||= requestAnimationFrame(flush);
    },
    [flush],
  );
  return Object.assign(add, { flush });
}
