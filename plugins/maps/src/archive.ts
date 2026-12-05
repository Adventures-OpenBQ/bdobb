// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import { Unzip,UnzipInflate } from "fflate";
const MAX_INPUT=8*1024*1024,MAX_OUTPUT=16*1024*1024,MAX_FILES=64;
function refuse(message:string):never {throw Error(`Map archive ${message}`);}
function safeName(name:string) {
  let value=name;
  for(let i=0;i<8;i++) {
    if(!value || value.startsWith('/') || (/[\\:]/.test(value) || [...value].some(c=>c.charCodeAt(0)<32 || c.charCodeAt(0)===127)) || value.split('/').some(p=>p==='.' || p==='..'))refuse('path refused');
    let next:string;try{next=decodeURIComponent(value);}catch{return refuse('path encoding refused');}
    if(next===value)return;value=next;
  }
  refuse('path encoding refused');
}
const crcTable=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=(n&1) ? 0xedb88320^(n>>>1) : n>>>1;return n>>>0;});
function crc32(bytes:Uint8Array) {let crc=0xffffffff;for(const b of bytes)crc=crcTable[(crc^b)&255]^(crc>>>8);return (crc^0xffffffff)>>>0;}
type Entry={name:string;size:number;crc:number};
/** Validate ZIP directory before extraction; stream in 1 KiB compressed chunks
 * so lying size headers cannot allocate an unbounded decompression buffer. */
export function unzipMapArchive(bytes:Uint8Array):Record<string,Uint8Array> {
  if(bytes.length>MAX_INPUT || bytes.length<22)refuse('input size limit');
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let end=-1;
  for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(v.getUint32(i,true)===0x06054b50 && i+22+v.getUint16(i+20,true)===bytes.length){end=i;break;}
  if(end<0)refuse('invalid ZIP directory');
  const count=v.getUint16(end+10,true),start=v.getUint32(end+16,true),length=v.getUint32(end+12,true);
  if(v.getUint16(end+4,true)!==0 || v.getUint16(end+6,true)!==0 || v.getUint16(end+8,true)!==count || start+length!==end)refuse('unsupported ZIP layout');
  if(!count || count>MAX_FILES)refuse('file count limit');
  const entries=new Map<string,Entry>(),folded=new Set<string>();let offset=start,total=0;
  const decoder=new TextDecoder('utf-8',{fatal:true});
  for(let i=0;i<count;i++) {
    if(offset+46>end || v.getUint32(offset,true)!==0x02014b50)refuse('invalid ZIP entry');
    const flags=v.getUint16(offset+8,true),method=v.getUint16(offset+10,true),compressed=v.getUint32(offset+20,true),size=v.getUint32(offset+24,true),nameLength=v.getUint16(offset+28,true),extra=v.getUint16(offset+30,true),comment=v.getUint16(offset+32,true),local=v.getUint32(offset+42,true);
    if(offset+46+nameLength+extra+comment>end || local+30>start)refuse('invalid ZIP entry bounds');
    if(flags&1 || ![0,8].includes(method) || compressed===0xffffffff || size===0xffffffff || local===0xffffffff)refuse('unsupported encrypted or ZIP64 entry');
    const name=decoder.decode(bytes.subarray(offset+46,offset+46+nameLength));safeName(name);
    if(folded.has(name.toLowerCase()))refuse('duplicate filename');folded.add(name.toLowerCase());
    if((v.getUint32(offset+38,true)>>>16 & 0o170000)===0o120000)refuse('symbolic link refused');
    total+=size;if(size>MAX_INPUT || total>MAX_OUTPUT)refuse('expanded size limit');
    if(v.getUint32(local,true)!==0x04034b50 || v.getUint16(local+6,true)!==flags || v.getUint16(local+8,true)!==method)refuse('inconsistent ZIP local header');
    const localNameLength=v.getUint16(local+26,true),localExtra=v.getUint16(local+28,true);
    if(local+30+localNameLength+localExtra+compressed>start || decoder.decode(bytes.subarray(local+30,local+30+localNameLength))!==name)refuse('inconsistent ZIP path');
    if(!(flags&8) && (v.getUint32(local+18,true)!==compressed || v.getUint32(local+22,true)!==size))refuse('inconsistent ZIP size');
    entries.set(name,{name,size,crc:v.getUint32(offset+16,true)});offset+=46+nameLength+extra+comment;
  }
  if(offset!==end)refuse('invalid ZIP directory size');
  const output:Record<string,Uint8Array>=Object.create(null);let expanded=0;const seen=new Set<string>();
  const unzip=new Unzip(file=>{
    const expected=entries.get(file.name);if(!expected || seen.has(file.name))refuse('unexpected or duplicate stream path');seen.add(file.name);
    let size=0;const chunks:Uint8Array[]=[];
    file.ondata=(error,data,final)=>{
      if(error)throw error;size+=data.length;expanded+=data.length;
      if(size>expected.size || size>MAX_INPUT || expanded>MAX_OUTPUT)refuse('stream expanded size limit');
      chunks.push(data);
      if(final) {
        if(size!==expected.size)refuse('stream size mismatch');
        const result=new Uint8Array(size);let n=0;for(const chunk of chunks){result.set(chunk,n);n+=chunk.length;}
        if(crc32(result)!==expected.crc)refuse('CRC mismatch');
        if(!file.name.endsWith('/'))output[file.name]=result;
      }
    };file.start();
  });unzip.register(UnzipInflate);
  for(let i=0;i<bytes.length;i+=1024)unzip.push(bytes.subarray(i,i+1024),i+1024>=bytes.length);
  if(seen.size!==entries.size)refuse('incomplete stream');
  return output;
}
