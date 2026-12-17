// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useRef } from 'react';
import { useDrawerGeometry } from './useDrawerGeometry';
function Harness({ready=false,open=true}:{ready?:boolean;open?:boolean}) {
 const root=useRef<HTMLDivElement>(null);const result=useDrawerGeometry(root,'arrange',.45,ready,open);
 return <div ref={root} className="geometry-root"><div className="pivot-splitter"/><div className="table-execution-layout"><table><thead/><tbody>{ready?<tr><td>value</td></tr>:null}</tbody></table><div className="table-total-footer"/></div><div className="pivot-footer-strip"><div className="table-selection-controls"/></div><output>{result.mode}</output><span data-testid="body-height">{result.bodyH}</span></div>;
}
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
function dimensions(height:number){vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(function(this:HTMLElement){const h=this.classList.contains('geometry-root')?height:this.classList.contains('pivot-footer-strip')?26:this.classList.contains('table-total-footer')?60:this.classList.contains('pivot-splitter')?6:this.classList.contains('table-selection-controls')?24:this.tagName==='THEAD'?40:this.tagName==='TR'?30:0;return {height:h,width:900,x:0,y:0,top:0,left:0,bottom:h,right:900,toJSON:()=>({})};});}
it('fills until real table rows are measured, then remeasures ready DOM without a container resize',()=>{
 dimensions(600);const view=render(<Harness/>);expect(screen.getByRole('status')).toHaveTextContent('fill');view.rerender(<Harness ready/>);expect(screen.getByRole('status')).toHaveTextContent('split');
});
it('reserves detached totals as well as the header and three rows',()=>{
 dimensions(300);render(<Harness ready/>);expect(screen.getByRole('status')).toHaveTextContent('fill');
});

it('uses the same totals-excluded height for the split percentage and fit policy',()=>{dimensions(600);render(<Harness ready/>);expect(screen.getByTestId('body-height')).toHaveTextContent('508');});

it.each([[328,'fill',236],[329,'split',237],[350,'split',258]] as const)('counts the selection strip once at the three-row boundary (%s)',(height,mode,body)=>{dimensions(height);render(<Harness ready/>);expect(screen.getByRole('status')).toHaveTextContent(mode);expect(screen.getByTestId('body-height')).toHaveTextContent(String(body));});


it('does not measure or subscribe while the drawer is closed, then measures immediately on open',()=>{
 dimensions(600);
 const reads=vi.mocked(HTMLElement.prototype.getBoundingClientRect);
 const resize=vi.fn(function(){return {observe:vi.fn(),disconnect:vi.fn()};});
 const mutation=vi.fn(function(){return {observe:vi.fn(),disconnect:vi.fn()};});
 vi.stubGlobal('ResizeObserver',resize);vi.stubGlobal('MutationObserver',mutation);
 const view=render(<Harness ready open={false}/>);
 expect(reads).not.toHaveBeenCalled();expect(resize).not.toHaveBeenCalled();expect(mutation).not.toHaveBeenCalled();
 view.rerender(<Harness ready open/>);
 expect(reads).toHaveBeenCalled();expect(screen.getByRole('status')).toHaveTextContent('split');
 expect(resize).toHaveBeenCalledTimes(1);expect(mutation).toHaveBeenCalledTimes(1);
});

it('disconnects both observers on close and measures the current size on reopen',()=>{
 let height=600;
 const reads=vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(function(this:HTMLElement){const h=this.classList.contains('geometry-root')?height:this.tagName==='THEAD'?40:this.tagName==='TR'?30:0;return {height:h,width:900,x:0,y:0,top:0,left:0,bottom:h,right:900,toJSON:()=>({})};});
 const stopped:ReturnType<typeof vi.fn>[]=[];
 const observer=vi.fn(function(){const disconnect=vi.fn();stopped.push(disconnect);return {observe:vi.fn(),disconnect};});
 vi.stubGlobal('ResizeObserver',observer);vi.stubGlobal('MutationObserver',observer);
 const view=render(<Harness ready/>);
 expect(screen.getByRole('status')).toHaveTextContent('split');
 view.rerender(<Harness ready open={false}/>);
 expect(stopped.every(disconnect=>disconnect.mock.calls.length===1)).toBe(true);
 reads.mockClear();height=100;
 view.rerender(<Harness ready={false} open={false}/>);
 expect(reads).not.toHaveBeenCalled();
 view.rerender(<Harness ready open/>);
 expect(screen.getByRole('status')).toHaveTextContent('fill');
 view.unmount();expect(stopped.every(disconnect=>disconnect.mock.calls.length===1)).toBe(true);
});

it('remeasures late row DOM while open even when the ready input does not change',async()=>{
 dimensions(600);
 render(<Harness/>);
 expect(screen.getByRole('status')).toHaveTextContent('fill');
 await act(async()=>{const row=document.createElement('tr');row.innerHTML='<td>late row</td>';document.querySelector('tbody')!.append(row);});
 expect(screen.getByRole('status')).toHaveTextContent('split');
});

it('measures newly wrapped headers on reopen before a previous fill layout can hide the table',()=>{
 let height=120,header=20,row=20;
 vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(function(this:HTMLElement){const h=this.closest('[hidden]')?0:this.classList.contains('geometry-root')?height:this.tagName==='THEAD'?header:this.tagName==='TR'?row:0;return {height:h,width:900,x:0,y:0,top:0,left:0,bottom:h,right:900,toJSON:()=>({})};});
 function Reopening({open}:{open:boolean}){
  const root=useRef<HTMLDivElement>(null);const geometry=useDrawerGeometry(root,'arrange',.45,true,open);
  return <div className="geometry-root" ref={root}><div className="table-execution-layout" hidden={open&&geometry.mode==='fill'&&geometry.measured}><table><thead/><tbody><tr><td>row</td></tr></tbody></table></div><output>{geometry.mode}</output></div>;
 }
 const view=render(<Reopening open/>);
 expect(screen.getByRole('status')).toHaveTextContent('fill');
 view.rerender(<Reopening open={false}/>);
 height=400;header=180;row=30;
 view.rerender(<Reopening open/>);
 expect(screen.getByRole('status')).toHaveTextContent('fill');
});
it('counts the selection controls only once in the footer',()=>{dimensions(350);render(<Harness ready/>);expect(screen.getByRole('status')).toHaveTextContent('split');});
