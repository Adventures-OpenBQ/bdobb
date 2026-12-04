// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { useEffect, useState } from "react";

const MINUTE = 60_000;

/**
 * Milliseconds from `now` to the next minute boundary. Shared with
 * useWidgetData, whose cron refetch wakes on the same boundaries.
 */
export function msToNextMinute(now = Date.now()): number {
  return MINUTE - (now % MINUTE);
}

/**
 * Ticks on the minute boundary rather than on an interval.
 *
 * The clock shows HH:MM and has no second hand, so a per-second timer would
 * wake the app sixty times a minute to change nothing on screen fifty-nine of
 * them. Scheduling to the boundary also means the digits flip at the same
 * instant the real minute does, instead of up to an interval late.
 */
export function useMinuteTick(enabled = true): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout>;

    const schedule = () => {
      const ms = msToNextMinute();
      timer = setTimeout(() => {
        setNow(new Date());
        schedule();
      }, ms);
    };

    schedule();
    return () => clearTimeout(timer);
  }, [enabled]);

  return now;
}
