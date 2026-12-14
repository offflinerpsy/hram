// Live roster. The public journal contains only events already exposed by the
// temple. A person is keyed by their coven plus their role/name, never by name alone.
const HISTORY = 6;
export function createCity(people, previous={}, now=Date.now) {
  const roster = new Map(people.map(person=>[person.id, person]));
  if (roster.size!==people.length) throw Error('Повтор идентификатора служителя');
  const byName = new Map(people.map(p=>[JSON.stringify([p.clan,p.name]),p.id]));
  const jobs = new Map(), recent = new Map();
  let next=null, revision=0;
  function add(id, entry) {
    const list=recent.get(id)||[];
    if (!list.some(e=>e.ts===entry.ts && e.type===entry.type && e.rite===entry.rite && e.text===entry.text)) {
      list.push(entry);
      list.sort((a,b)=>a.ts-b.ts);
      recent.set(id,list.slice(-HISTORY));
    }
  }
  function remember(event) {
    if (!['rite','edict','resonance'].includes(event.type) || !Number.isSafeInteger(event.ts) ||
        typeof event.text!=='string' || typeof event.rite!=='string') return;
    const {type,ts,rite,source,topic,text}=event;
    const entry={type,ts,rite,source,topic,text};
    if(type==='rite' && event.order==='d1') entry.order='d1';
    if(type==='resonance'){
      for (const id of roster.keys()) add(id,entry);
    } else {
      const id=event.actor || byName.get(JSON.stringify([event.clan,event.shaman]));
      if (roster.has(id)) add(id,entry);
    }
  }
  for (const [id,items] of Object.entries(previous?.recent||{})){
    if (roster.has(id) && Array.isArray(items)) {
      for(const event of items.slice(-HISTORY)) {
        if (event?.type==='resonance') {
          if(Number.isSafeInteger(event.ts) && typeof event.rite==='string' && typeof event.text==='string')
            add(id,{type:'resonance',ts:event.ts,rite:event.rite,text:event.text,source:event.source});
        } else if(event) remember({...event,actor:id});
      }
    }
  }
  if(Array.isArray(previous?.feed)) for(const entry of previous.feed) if(entry) remember(entry);
  function schedule(at, ids, kind) {
    next={at,ids,kind};
    revision++;
  }
  function begin(person, rite, kind) {
    if(jobs.has(person.id))return false;
    jobs.set(person.id,{id:person.id,rite,kind,since:now()});
    revision++;
    return true;
  }
  function end(person) {
    if(jobs.delete(person.id)) revision++;
  }
  function person(id) {
    const p=roster.get(id);
    if(!p)return null;
    return {id:p.id,clan:p.clan,name:p.name,chief:p.chief,count:p.count,lastRiteAt:p.lastRiteAt,
      active:jobs.get(id) || null,
      next:next?.ids.includes(id)?{at:next.at,kind:next.kind}:null,
      recent:(recent.get(id)||[]).slice().reverse()};
  }
  return {
    schedule,begin,end,remember,person,
    exportHistory:()=>Object.fromEntries(recent),
    snapshot:()=>({revision,next,jobs:[...jobs.values()]}),
  };
}
