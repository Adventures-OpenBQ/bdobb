/* global console, process */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const files={};
function visit(name){
 const stat=fs.statSync(name);
 if(stat.isDirectory()){for(const child of fs.readdirSync(name).sort())visit(path.join(name,child));}
 else if(stat.isFile())files[name]=crypto.createHash('sha256').update(fs.readFileSync(name)).digest('hex');
}
for(const root of ['/app','/usr/local/lib','/opt/node/bin/node','/lib/x86_64-linux-gnu','/lib64/ld-linux-x86-64.so.2'])visit(root);
console.log(JSON.stringify({architecture:process.arch,node:process.version,files},null,2));
