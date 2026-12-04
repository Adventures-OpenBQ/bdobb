// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import {afterEach,expect,test,vi} from 'vitest';
import {installSourceControls} from '../src/source-controls';
afterEach(()=>document.body.replaceChildren());
test('disabled sources make no request; enabling and removing use the declared definition',()=>{
 const map={addSource:vi.fn(),addLayer:vi.fn(),removeLayer:vi.fn(),removeSource:vi.fn(),setTerrain:vi.fn(),setPitch:vi.fn()};
 const controls=document.createElement('div'),save=vi.fn(),error=vi.fn();
 installSourceControls(map as never,[{id:'picture',name:'Radar',attribution:'Synthetic radar',kind:'image',coordinates:[[-2,3],[2,3],[2,0],[-2,0]]}],new Set(),{},controls,save,error);document.body.append(controls);
 expect(map.addSource).not.toHaveBeenCalled();const checkbox=controls.querySelector('input')!;checkbox.click();expect(controls.querySelector('.bdobb-maps-source-credit')?.textContent).toBe('Synthetic radar');
 expect(map.addSource).toHaveBeenCalledWith('declared-picture',expect.objectContaining({type:'image',url:'bdobb-map://resource/picture'}));expect(save).toHaveBeenLastCalledWith('source:picture',true);
 checkbox.click();expect(map.removeSource).toHaveBeenCalledWith('declared-picture');expect(save).toHaveBeenLastCalledWith('source:picture',false);expect(error).not.toHaveBeenCalled();
});
test('terrain retains its encoding and becomes removable',()=>{
 const map={addSource:vi.fn(),addLayer:vi.fn(),removeLayer:vi.fn(),removeSource:vi.fn(),setTerrain:vi.fn(),setPitch:vi.fn()};const controls=document.createElement('div');
 installSourceControls(map as never,[{id:'dem',kind:'raster-dem',encoding:'terrarium'}],new Set(['dem']),{},controls,vi.fn(),vi.fn());document.body.append(controls);
 expect(map.addSource).toHaveBeenCalledWith('declared-dem',expect.objectContaining({encoding:'terrarium'}));expect(map.setTerrain).toHaveBeenCalledWith({source:'declared-dem',exaggeration:1.5});
 controls.querySelector('input')!.click();expect(map.setTerrain).toHaveBeenLastCalledWith(null);
});
