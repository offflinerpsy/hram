// Produce a private, standalone practice page without importing a user profile.
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
const read = p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
export function build() {
  const template=read('molba/study/minute.html');
  const core=read('molba/study/rhythm.mjs').replace(/^export /gm,'');
  const rows=JSON.parse(read('molba/src/molba/gratitude.json')).lines;
  if(rows.length!==24 || rows.some((r,i)=>r.id!=='g'+String(i+1).padStart(2,'0')||!r.text||!r.theme))throw Error('catalog');
  const data=JSON.stringify(rows).replaceAll('<','\\u003c');
  if(template.split('/* STUDY */').length!==2)throw Error('template');
  return template.replace('/* STUDY */',()=>core+'\nconst catalog='+data+';');
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw Error('Provide an unused path for the HTML output');
  writeFileSync(process.argv[2],build(),{flag:'wx',mode:0o600});
}
