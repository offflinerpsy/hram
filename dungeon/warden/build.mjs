import { readFileSync, writeFileSync } from 'node:fs';
const path = name => new URL('./'+name,import.meta.url);
const read = name => readFileSync(path(name),'utf8');

function bundle(shell, sources) {
  let out=shell.replace(/\r\n/g,'\n');
  for (const name of ['world','lab','game']) {
    const js=sources[name].replace(/\r\n/g,'\n');
    if (/<\/script[\s>]/i.test(js)) throw Error(name+': raw script close');
    const mark='<script defer src="'+name+'.js"></script>';
    if (out.split(mark).length!==2) throw Error(name+': marker must occur exactly once');
    out=out.replace(mark,()=>'<script>\n'+js.trimEnd()+'\n</script>');
  }
  if (/<script\b[^>]*\bsrc\s*=/i.test(out)) throw Error('External script in offline bundle');
  return out;
}

const output=bundle(read('shell.html'),Object.fromEntries(['world','lab','game'].map(id=>[id,read(id+'.js')])));
if (process.argv.includes('--check')) {
  if (read('index.html')!==output) { console.error('warden/index.html is stale'); process.exitCode=1; }
} else { writeFileSync(path('index.html'),output); }
