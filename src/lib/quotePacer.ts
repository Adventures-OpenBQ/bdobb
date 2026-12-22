// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

/** One ordered batch per animation frame. A credit includes both in-flight
 * and buffered data. No timers or further requests while the feed is idle. */
export class QuotePacer {
  private queue: unknown[][] = [];
  private outstanding = 1; // subscription grants the first batch
  private frame: number | undefined;
  private previous = 0;
  private intervals: number[] = [];
  private hz: 60 | 120 = 60;
  private depth = 3;
  private spare = 0;
  private probe = 25;
  private probeAt = 0;
  private sent: number[] = [NaN]; // implicit first credit
  private latencies: number[] = [];
  private arrival = -Infinity;
  private lastGrant = -Infinity;

  constructor(
    private readonly grant: (hz: 60 | 120) => void,
    private readonly draw: (rows: unknown[]) => void,
    private readonly fail: () => void,
  ) {
    document.addEventListener("visibilitychange", this.schedule);
  }

  receive(rows: unknown[]) {
    if (this.queue.length >= this.outstanding) return this.fail();
    const sent = this.sent.shift();
    const now = performance.now();
    // Waiting for a quiet symbol is not a measurement of network latency.
    if (sent !== undefined && now - this.arrival < 2000 / this.hz && now - sent < 100) {
      this.latencies.push(now - sent);
      if (this.latencies.length > this.hz / 2) this.latencies.shift();
    }
    this.arrival = now;
    if (now >= this.probeAt) {
      this.probe = 25;
      this.probeAt = now + 5000;
    }
    this.queue.push(rows);
    this.schedule();
  }

  dispose() {
    document.removeEventListener("visibilitychange", this.schedule);
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.queue = [];
  }

  private schedule = () => {
    if (!document.hidden && this.frame === undefined && (this.queue.length || this.outstanding < this.depth || this.probe > 0)) {
      this.frame = requestAnimationFrame(this.tick);
    }
  };

  private tick = (time: number) => {
    this.frame = undefined;
    if (document.hidden) return;
    if (this.probe) this.probe--;
    const gap = time - this.previous;
    this.previous = time;
    // An idle market gives no evidence of display speed. Only upgrade on
    // sustained fast callbacks, and downgrade when the browser falls behind.
    if (gap > 50) this.intervals = [];
    else if (gap > 0) this.intervals.push(gap);
    if (this.intervals.length >= 24) {
      const mean = this.intervals.reduce((a, b) => a + b, 0) / this.intervals.length;
      const next = mean <= 8.6 ? 120 : 60;
      if (this.hz !== next) {
        this.latencies = [];
        this.hz = next;
        this.depth = next === 120 ? 6 : 3;
      }
      this.intervals = [];
    }
    const rows = this.queue.shift();
    if (rows) this.outstanding--;
    const period = 1000 / this.hz;
    const floor = this.hz === 120 ? 6 : 3;
    const times = this.latencies.slice().sort((a, b) => a - b);
    const p95 = times[Math.ceil(times.length * .95) - 1] ?? 0;
    const target = Math.min(12, Math.max(floor, Math.ceil((p95 + 1) / period)));
    if (target >= this.depth) {
      this.depth = target;
      this.spare = 0;
    } else if (++this.spare >= this.hz * 4) {
      this.depth--;
      this.spare = 0;
    }
    if (this.outstanding < this.depth && time + 0.25 >= this.lastGrant + period) {
      this.lastGrant = Math.max(time - period / 2, this.lastGrant + period);
      this.outstanding++;
      this.sent.push(performance.now());
      this.grant(this.hz);
    }
    if (rows) this.draw(rows);
    this.schedule();
  };
}
