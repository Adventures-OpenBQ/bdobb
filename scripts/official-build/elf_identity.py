"""Identify every runtime-allocated ELF section, independent of stripped debug tables."""
import struct,hashlib

def identity(raw):
 assert raw[:6]==b'\x7fELF\x02\x01' and len(raw)>=64
 shoff=struct.unpack_from('<Q',raw,40)[0];size,count,stridx=struct.unpack_from('<HHH',raw,58);assert size==64 and 0<stridx<count<65536 and shoff+size*count<=len(raw)
 heads=[struct.unpack_from('<IIQQQQIIQQ',raw,shoff+i*size) for i in range(count)];names=heads[stridx];assert names[1]==3 and names[4]+names[5]<=len(raw);strings=raw[names[4]:names[4]+names[5]];sections={}
 for sh in heads:
  assert sh[0]<len(strings);end=strings.index(b'\0',sh[0]);name=strings[sh[0]:end].decode('ascii')
  if not sh[2]&2:continue
  assert name and name not in sections;assert sh[1]==8 or sh[4]+sh[5]<=len(raw)
  sections[name]={'type':sh[1],'flags':sh[2],'address':sh[3],'bytes':sh[5],'alignment':sh[8],'sha256':None if sh[1]==8 else hashlib.sha256(raw[sh[4]:sh[4]+sh[5]]).hexdigest()}
 assert '.text' in sections and sections['.text']['flags']&4 and sections['.text']['bytes']>0
 phoff=struct.unpack_from('<Q',raw,32)[0];phsize,phcount=struct.unpack_from('<HH',raw,54);assert phsize==56 and 0<phcount<65536 and phoff+phsize*phcount<=len(raw);programs=[]
 for i in range(phcount):
  ph=struct.unpack_from('<IIQQQQQQ',raw,phoff+i*phsize);assert ph[2]+ph[5]<=len(raw);segment=bytearray(raw[ph[2]:ph[2]+ph[5]])
  # GNU strip changes only section-table locator/count fields inside ELF header.
  for start,end in [(40,48),(58,64)]:
   for at in range(max(start,ph[2]),min(end,ph[2]+ph[5])):segment[at-ph[2]]=0
  programs.append({'type':ph[0],'flags':ph[1],'offset':ph[2],'virtual_address':ph[3],'physical_address':ph[4],'file_bytes':ph[5],'memory_bytes':ph[6],'alignment':ph[7],'segment_sha256_section_table_fields_zeroed':hashlib.sha256(segment).hexdigest()})
 return {'program_headers':programs,'ident':raw[:16].hex(),'type':struct.unpack_from('<H',raw,16)[0],'machine':struct.unpack_from('<H',raw,18)[0],'entry':struct.unpack_from('<Q',raw,24)[0],'flags':struct.unpack_from('<I',raw,48)[0],'allocated_sections':sections}
