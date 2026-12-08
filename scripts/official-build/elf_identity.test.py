import struct,copy
from elf_identity import identity
b=bytearray(512);b[:16]=b'\x7fELF\x02\x01\x01'+bytes(9);struct.pack_into('<HHIQQQIHHHHHH',b,16,2,183,1,0x401000,64,256,0,64,56,2,64,3,2)
struct.pack_into('<IIQQQQQQ',b,64,1,5,0,0x400000,0x400000,256,256,4096);struct.pack_into('<IIQQQQQQ',b,120,0x6474e551,6,0,0,0,0,0,16)
b[192:196]=b'CODE';b[208:225]=b'\0.text\0.shstrtab\0\0';struct.pack_into('<IIQQQQIIQQ',b,320,1,1,6,0x4000c0,192,4,0,0,4,0);struct.pack_into('<IIQQQQIIQQ',b,384,7,3,0,0,208,17,0,0,1,0)
a=identity(bytes(b));controls=0
for at in [192,124,72,24]:
 c=bytearray(b);c[at]^=1;assert identity(bytes(c))!=a;controls+=1
# A section-table-locator move is the precise strip-only header normalization.
c=bytearray(b);c.extend(bytes(256));c[512:704]=b[256:448];struct.pack_into('<Q',c,40,512);assert identity(bytes(c))==a;controls+=1
c=bytearray(b);c[500]=99;assert identity(bytes(c))==a;controls+=1
for raw in [b'',b'BAD'+bytes(b[3:]),bytes(b[:300])]:
 try:identity(raw)
 except (AssertionError,ValueError,struct.error):controls+=1
 else:raise AssertionError('Malformed ELF accepted')
print({'status':'PASS','controls':controls})
