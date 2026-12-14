import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const skip=new Set(['.git','node_modules','.venv','state','logs','tracks','preview','player','__pycache__']);
function walk(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>skip.has(e.name)?[]:e.isDirectory()?walk(path.join(dir,e.name)):[path.join(dir,e.name)]);}
const all=walk(root);
let count=0;
for(const file of all.filter(f=>/\.(mjs|cjs|js)$/.test(f))){
 const r=spawnSync(process.execPath,['--check',file],{encoding:'utf8'});
 if(r.status!==0){process.stderr.write(r.stderr);process.exit(r.status??1);}
 count++;
}
const py=String.raw`import ast,json,pathlib,sys
files=json.loads(sys.argv[1])
for f in files: ast.parse(pathlib.Path(f).read_text(),filename=f)
print('Python syntax:',len(files),'files')`;
const r=spawnSync(process.env.PYTHON||'python3',['-c',py,JSON.stringify(all.filter(f=>f.endsWith('.py')))],{encoding:'utf8'});
process.stdout.write(r.stdout||'');process.stderr.write(r.stderr||'');
if(r.status!==0)process.exit(r.status??1);
console.log('JavaScript syntax:',count,'files');
