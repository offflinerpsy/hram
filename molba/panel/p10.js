function papers10(){
 const p=data.papers10,d=data.test10,b=$('lab10');
 if(!b||!p?.records?.length)return;
 b.hidden=false;
 const key=p.at+'-'+(d?.at||0);
 if(b.dataset.key===key)return;
 b.dataset.key=key;
 const map=new Map(p.records.map(q=>[q.id,q]));
 const tabs={wording:['Фразы','В эксперименте реакция на одну и ту же фразу у участников различалась.','19493324'],spacing:['Интервалы','В исследованиях памяти полезный интервал между повторами зависел от срока, на который нужно запомнить материал.','16719566'],music:['Музыка','В обзоре участники оценивали сон лучше после прослушивания музыки. Эффект нашей минутной записи отдельно не проверяли.','36000763'],rhythm:['Ритмы','Данные 14 исследований о синхронизации мозговых ритмов противоречивы.','37205669']};
 const kind={review:'Обзор',meta:'Метаанализ',trial:'Испытание',study:'Исследование'};
 const link=(id,label,cls='')=>{const a=el('a',cls,label);if(/^\d{5,10}$/.test(id))a.href='https://pubmed.ncbi.nlm.nih.gov/'+id+'/';a.rel='noopener noreferrer';a.target='_blank';return a};
 const summary=el('summary');summary.append(el('strong','','Исследования'),el('span','',p.records.length+' · PubMed'));
 b.replaceChildren(summary);
 if(d){
  const box=el('div','p10-result'),bars=el('div'),label=el('div','','Сходство соседних фраз');
  label.append(el('small','',(d.audit?'Сравнение на готовой серии':'Озвученная серия')+' · '+date(d.at)),el('small','','Чем меньше штраф, тем разнообразнее порядок.'));
  for(const [name,value] of [['Исходный',d.original],['Перестановки',d.baseline],['Точный поиск',d.final]]){
   const row=el('div','p10-metric',name),fill=el('i');fill.style.width=Math.max(1,Math.min(100,100*value/Math.max(0.1,d.original)))+'%';
   row.append(fill,el('span','',value.toFixed(3).replace('.',',')));bars.append(row);
  }
  box.append(label,bars);b.append(box);
 }
 const bar=el('div','p10-actions'),note=el('p','p10-note'),list=el('div'),q=el('input'),more=el('button','','Ещё 5');
 q.type='search';q.placeholder='Название, журнал или год';q.setAttribute('aria-label','Поиск в выбранной теме');more.type='button';
 let topic='wording',limit=3;
 function refresh(){
  for(const a of bar.querySelectorAll('button'))a.setAttribute('aria-pressed',String(a.dataset.tab===topic));
  const [title,t,id]=tabs[topic];note.replaceChildren(document.createTextNode(t),link(id,'Источник'));
  const values=p.rank[topic].map(x=>map.get(x)).filter(Boolean).filter(z=>[z.title,z.year,z.journal,z.id,kind[z.kind]].join(' ').toLowerCase().includes(q.value.trim().toLowerCase()));
  list.replaceChildren(el('small','',values.length+' из '+p.rank[topic].length+' · по смыслу и словам · '+date(p.at)));
  for(const z of values.slice(0,limit)){const a=link(z.id,z.title,'p10-paper');a.append(el('small','',[kind[z.kind],z.journal,z.year].join(' · ')));list.append(a)}
  more.hidden=limit>=values.length;
 }
 for(const key of Object.keys(tabs)){
  const a=el('button','',tabs[key][0]+' '+p.rank[key].length);a.type='button';a.dataset.tab=key;
  a.addEventListener('click',()=>{topic=key;limit=3;q.value='';refresh()});bar.append(a)
 }
 q.addEventListener('input',()=>{limit=3;refresh()});more.addEventListener('click',()=>{limit+=5;refresh()});
 bar.append(q);b.append(bar,note,list,more);refresh();
}
