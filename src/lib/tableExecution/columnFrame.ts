// Copyright 2026 SecretoftheUniverse.com LLC.
// SPDX-License-Identifier: AGPL-3.0-only

/** BDC1. The registry supplies the schema. Never turn an unpaired surrogate into U+FFFD. */
export function columnFrame(handle: string, offset: number, ids: string[], fields: (string | number)[][]) {
  const count = Math.min(ids.length - offset, 16384);
  if (!/^[a-f0-9-]{36}$/.test(handle) || !Number.isSafeInteger(offset) || offset < 0 || count < 1)
    throw Error('Invalid native frame');
  const encoder = new TextEncoder();
  const columns = [ids, ...fields];
  const limit = 8 << 20;
  let capacity = 48;
  for (const col of columns) {
    if (col.length !== ids.length) throw Error('Invalid native column');
    for (let i = offset; i < offset + count; i++) {
      const v = col[i];
      capacity += typeof v === 'number' ? 8 : 4 + 3 * v.length;
    }
  }
  const buf = new Uint8Array(Math.min(capacity, limit));
  const view = new DataView(buf.buffer);
  encoder.encodeInto('BDC1' + handle, buf);
  view.setUint32(40, offset, true);
  view.setUint32(44, count, true);
  let cursor = 48;
  for (const col of columns) {
    for (let i = offset; i < offset + count; i++) {
      const value = col[i];
      if (typeof value === 'number') {
        if (!Number.isFinite(value)) throw Error('Invalid native number');
        view.setFloat64(cursor, value, true);
        cursor += 8;
      } else {
        if (/[\uD800-\uDFFF]/u.test(value)) throw Error('Invalid native text');
        const {read, written} = encoder.encodeInto(value, buf.subarray(cursor + 4));
        if (read !== value.length) throw Error('Column frame exceeds byte budget');
        view.setUint32(cursor, written, true);
        cursor += 4 + written;
      }
    }
  }
  // The IPC transport must receive exactly the populated bytes.
  return { bytes: buf.slice(0, cursor), count };
}
