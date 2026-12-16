// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, it } from 'vitest';
import { read, utils } from 'xlsx';
import { toJson, toJsonRows, toXlsx } from './export';

const counts = [{count:0n},{count:9007199254740993n}];
const exact = [{count:'0'},{count:'9007199254740993'}];

it.each([toJson,toJsonRows])('exports counts as decimal text via %s', serialize => {
  expect(JSON.parse(serialize(counts))).toEqual(exact);
});

it('writes exact SQL integers as text cells in the Excel file', async () => {
  const book = read(await toXlsx(counts));
  expect(utils.sheet_to_json(book.Sheets.Data)).toEqual(exact);
});
