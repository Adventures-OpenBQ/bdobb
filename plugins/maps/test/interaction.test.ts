// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import {expect,test} from 'vitest';
import {readState,selectionParams,stateSelection,stateForSelection} from '../src/interaction';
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

test('restore the camera only for the same set of selected states', () => {
 const viewport = {center:[-102,30],zoom:5,pitch:0,bearing:0};
 const saved = {viewport, viewportSelection:'TX', visibility:{stores:false}, time:2020};
 expect(stateForSelection(saved, stateSelection({state:'TX'})).viewport).toEqual(viewport);
 expect(stateForSelection(saved, stateSelection({state:'TX,CA'}))).toEqual({
   version:1, visibility:{stores:false}, time:2020
 });
 expect(stateSelection({state:'tx, CA,TX'})).toBe(stateSelection({state:'CA,TX'}));
 expect(stateForSelection({viewport}, stateSelection({state:'IA'})).viewport).toBeUndefined();
 expect(stateForSelection({viewport}, stateSelection({})).viewport).toEqual(viewport);
});


test('camera state retains US inset mode through bounded serialization', () => {
 const viewport = {center:[-100,35],zoom:3,pitch:0,bearing:0,stateInsets:true};
 expect(readState({viewport,viewportSelection:'CA,TX'})).toMatchObject({viewport,viewportSelection:'CA,TX'});
});

test('camera restoration distinguishes natural geography from US insets without losing state selection guards', () => {
 const viewport = {center:[-100,35],zoom:3,pitch:0,bearing:0};
 const natural = {viewport,viewportSelection:'CA,TX',visibility:{states:false},time:2020};
 const insets = {...natural,viewport:{...viewport,stateInsets:true}};
 expect(stateForSelection(natural,'CA,TX',{stateInsets:true}).viewport).toBeUndefined();
 expect(stateForSelection(insets,'CA,TX',{}).viewport).toBeUndefined();
 expect(stateForSelection(insets,'CA,TX',{stateInsets:true}).viewport).toEqual(insets.viewport);
 expect(stateForSelection(insets,'IA',{stateInsets:true}).viewport).toBeUndefined();
});
