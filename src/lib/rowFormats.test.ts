// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { expect, it } from 'vitest';
import { rowFormats } from './rowFormats';
import { tableColumns } from './tableColumns';
import { normalizeWidgets } from './widgetsJson';

it('accepts bounded declarative values and refuses executable, inherited and unmatched formats', () => {
 const rows=JSON.parse('[{"USD":0.00619559,"GBP":0.00479564,"bad":3,"__proto__":1,"_fmt":{"USD":{"decimalPlaces":6,"suffix":"ignored"},"GBP":{"decimalPlaces":6,"formatterFn":"fetch"},"ghost":{"decimalPlaces":5},"bad":{"decimalPlaces":9000,"formatterFn":"script"},"__proto__":{"formatterFn":"int"}}}]');
 const [formats]=rowFormats(rows,'_fmt');
 expect(formats.USD).toEqual({decimalPlaces:6});expect(formats.GBP).toEqual({decimalPlaces:6});
 expect(Object.hasOwn(formats,'bad')).toBe(false);expect(Object.hasOwn(formats,'ghost')).toBe(false);
 expect(Object.hasOwn(formats,'__proto__')).toBe(true);expect(formats.__proto__).toEqual({formatterFn:'int'});
 expect(Object.getPrototypeOf(formats)).toBeNull();expect(({} as Record<string,unknown>).decimalPlaces).toBeUndefined();
 const inherited=Object.create({decimalPlaces:6});expect(rowFormats([{x:1,_fmt:{x:inherited}}],'_fmt')[0]).toEqual({});
 for(const decimalPlaces of [-1,21,Infinity,NaN,1.5,'6'])expect(rowFormats([{x:1,_fmt:{x:{decimalPlaces}}}],'_fmt')[0]).toEqual({});
});

it('ordinary fields and undeclared metadata remain data without explicit opt-in', () => {
 const rows=[{x:1,_fmt:{x:{decimalPlaces:6}},_user:'retain'}];
 expect(tableColumns(rows,{columns:[{field:'x'}]}).map(c=>c.field)).toEqual(['x','_fmt','_user']);
 expect(tableColumns(rows,{columns:[{field:'x'},{field:'_fmt'}],rowFormatField:'_fmt'}).map(c=>c.field)).toEqual(['x','_user']);
 for(const rowFormatField of [null,3,{},'', 'x'.repeat(4097)]){
  const [w]=normalizeWidgets({w:{type:'table',endpoint:'/e',data:{table:{columnsDefs:[{field:'x'}],rowFormatField}}}},'b').widgets;
  expect(w.table?.rowFormatField).toBeUndefined();
 }
});
