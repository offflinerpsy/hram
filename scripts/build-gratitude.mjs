// Replace only the marked panel. No rewriting of player, city or deployed state.
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
const file=fileURLToPath(new URL('../electronic-church/public/index.html',import.meta.url));
const data=JSON.parse(fs.readFileSync(new URL('../molba/src/molba/gratitude.json',import.meta.url),'utf8'));
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const begin='<!-- gratitude:v1 -->', end='<!-- /gratitude:v1 -->';
const lines=data.lines.map(({id,text,theme},i)=>
  `<p id="thanks-${escape(id)}" data-theme-name="${escape(theme)}" data-prompt="${escape(data.prompts[theme])}"${i?' hidden':''}>${escape(text)}</p>`);
const panel=`${begin}
<style>
#thanks {min-width:0;background:var(--px-panel);color:var(--px-paper);border:1px solid var(--px-line);box-shadow:0 2px var(--px-shadow);padding:.6rem .9rem;overflow-wrap:anywhere}
#thanks .thanks-head,#thanks footer{display:flex;align-items:center;justify-content:space-between;gap:.35rem 1rem;flex-wrap:wrap}
#thanks h2 {color:var(--px-gold);font-size:1rem;font-weight:650}
#thanks-next,#thanks-prev {min-width:44px;min-height:44px}
#thanks-lines {font-size:1rem;line-height:1.55;max-width:72ch}
#thanks small,#thanks footer{color:var(--px-muted);font-size:.8rem;font-variant-numeric:tabular-nums}
#thanks summary,.thanks-pair summary {color:var(--px-mint);cursor:pointer;min-height:44px;line-height:1.5;padding-block:.65rem;width:fit-content}
#thanks details p {max-width:68ch;margin-bottom:.65rem;line-height:1.55}
#thanks #thanks-prompt {color:var(--px-gold)}
#thanks [hidden],.cinema #thanks {display:none!important}
#thanks :focus-visible,.thanks-pair summary:focus-visible{outline:2px solid var(--px-gold);outline-offset:2px}
#thanks footer:empty {display:none}
</style>
<section id="thanks" aria-labelledby="thanks-heading">
 <div class="thanks-head">
  <div><h2 id="thanks-heading">Благодарность Вселенной</h2><small id="thanks-position">Жизнь · 1 / ${lines.length}</small></div>
  <div class="join" role="group" aria-label="Листать обращения">
   <button type="button" id="thanks-prev" class="btn btn-ghost join-item" aria-label="Предыдущее обращение">←</button>
   <button type="button" id="thanks-next" class="btn btn-ghost join-item" aria-label="Следующее обращение">→</button>
  </div>
 </div>
 <div id="thanks-lines" aria-live="polite" aria-atomic="true">
  ${lines.join('\n  ')}
 </div>
 <details><summary>Письмо Вселенной</summary>
  ${data.letter.map(s=>'<p>'+escape(s)+'</p>').join('\n  ')}
  <p id="thanks-prompt">${escape(data.prompts[data.lines[0].theme])}</p>
 </details>
 <footer><span id="thanks-total"></span><span id="thanks-city"></span></footer>
</section>
<script id="thanks-navigation">
(()=>{
 const by=id=>document.getElementById('thanks-'+id);
 const rows=Array.from(by('lines').children);
 let i=0;
 function move(delta){
   rows[i].hidden=true;
   i=(i+delta+rows.length)%rows.length;
   rows[i].hidden=false;
   by('position').textContent=rows[i].dataset.themeName+' · '+(i+1)+' / '+rows.length;
   by('prompt').textContent=rows[i].dataset.prompt;
 }
 by('prev').onclick=()=>move(-1);
 by('next').onclick=()=>move(1);
})();
</script>
${end}`;
const source=fs.readFileSync(file,'utf8');
const anchor='<div id="cloud-strip"';
if(source.split(anchor).length!==2)throw Error('City template changed');
const original=source.includes(begin)
  ? source.slice(source.indexOf(begin),source.indexOf(end)+end.length)
  : null;
if(original!==null&&(!original.endsWith(end)||source.split(begin).length!==2||source.split(end).length!==2))
  throw Error('Ambiguous gratitude markers');
const updated=original?source.replace(original,()=>panel):source.replace(anchor,()=>panel+'\n'+anchor);
if(process.argv.includes('--check')){
 if(updated!==source)throw Error('Run node scripts/build-gratitude.mjs');
}else if(updated!==source)fs.writeFileSync(file,updated);
console.log('Gratitude panel · '+lines.length+' phrases · '+data.letter.length+' paragraphs');
