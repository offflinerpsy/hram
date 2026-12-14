import fs from 'node:fs';
const path=n=>new URL('./'+n,import.meta.url);
const read=n=>fs.readFileSync(path(n),'utf8');
function assemble(shell, sources) {
  let out=shell.replace(/\r\n/g,'\n');
  const once=(pattern, replacement, label)=>{
    const m=out.match(pattern);
    if(m?.length!==1) throw Error('Expected one '+label+' tag');
    out=out.replace(pattern,()=>replacement);
  };
  const clean=s=>s.replace(/\r\n/g,'\n').trimEnd()+'\n';
  if (/<\/style[\s>]/i.test(sources.css)) throw Error('Unexpected raw style close');
  once(/<link\b(?=[^>]*\brel=["']stylesheet["'])(?=[^>]*\bhref=["'](?:\.\/)?style\.css["'])[^>]*>/gi,'<style>\n'+clean(sources.css)+'</style>','style.css');
  for(const name of ['world','engine','audio','game']) {
    if (/<\/script[\s>]/i.test(sources[name])) throw Error('Unexpected raw script close '+name);
    const re=new RegExp('<script\\b(?=[^>]*\\bsrc=["\\\'](?:\\./)?'+name+'\\.js["\\\'])[^>]*>\\s*</script\\s*>','gi');
    once(re,'<script>\n'+clean(sources[name])+'</script>',name+'.js');
  }
  if (/<script\b[^>]*\bsrc\s*=/i.test(out)||/<link\b[^>]*\brel=["']stylesheet["']/i.test(out)) throw Error('Offline asset referenced');
  return out.trimEnd()+'\n';
}
const html=assemble(read('shell.html'),{css:read('style.css'),world:read('world.js'),engine:read('engine.js'),audio:read('audio.js'),game:read('game.js')});
if(process.argv.includes('--check')){if(read('index.html')!==html)throw Error('Stale offline build');}else{fs.writeFileSync(path('index.html'),html);}
