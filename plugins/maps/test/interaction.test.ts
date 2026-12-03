// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import {expect,test} from 'vitest';
import {readState,selectionParams} from '../src/interaction';
test('selection changes only declared effective parameters with real values',()=>{
 expect(selectionParams({state:'TX',unused:'x'},{state:'IA',secret:'never',unused:null})).toEqual({state:'IA'});
 expect(selectionParams({state:'TX'},{code:'NY'})).toEqual({state:'NY'});
 expect(selectionParams({state:'TX'},{code:'00123'})).toEqual({});
 expect(selectionParams({state:'TX'},{props:JSON.stringify({state:'CA'})})).toEqual({state:'CA'});
});
test('viewport, visibility and time persist in bounded state without retaining arbitrary data',()=>{
 expect(readState({version:1,viewport:{center:[-93,42],zoom:6,pitch:40,bearing:-20},visibility:{stores:false},time:2020,credentials:'not retained'})).toEqual({version:1,viewport:{center:[-93,42],zoom:6,pitch:40,bearing:-20},visibility:{stores:false},time:2020});
 expect(readState({viewport:{center:[null,0],zoom:Infinity},visibility:{a:'false'},time:{}})).toEqual({version:1,visibility:{}});
 expect(Object.keys(readState({visibility:Object.fromEntries(Array.from({length:100},(_,i)=>['l'+i,true]))}).visibility)).toHaveLength(64);
});
