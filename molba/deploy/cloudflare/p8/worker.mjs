// Храм P-8. Scheduled only. No raw profile data.
const TOPICS = ['windfall', 'money_surprise', 'business_offer', 'reserve', 'debt_relief'];
// P8. 16-slot, five-minute programs. Common metric for a paired 8192 vs 262144 search.
// Candidate slots are not displayed readings. Per-minute reproducibility and bounded memory.
const MINUTE=60000, RUNS=262144, SLOTS=16, QUICK=8192;
function population(minute,body={}){
 const pool=TOPICS.map((topic,t)=>{
   const options=(Array.isArray(body.ideas)?body.ideas:[]).slice(0,30).filter(x=>x?.topic===topic).map(v=>clean5(v.text,t)).filter(Boolean);
   return [...new Set([...options.slice(0,5),BASE[t]])];
 });
 const texts=pool.flat(), offsets=[0], grams=texts.map(chunks5), n=texts.length;
 const weight=new Float64Array(n*n), start=new Float64Array(n);
 for(let i=1;i<5;i++)offsets[i]=offsets[i-1]+pool[i-1].length;
 for(let i=0;i<n;i++){
   start[i]=Math.min(2,Math.abs(10-texts[i].split(' ').length)*.12);
   for(let j=0;j<n;j++){
    // Penalise similar neighbouring openings and near-duplicate wording.
    weight[i*n+j]=4*(1-difference5(grams[i],grams[j]))+
     (texts[i].slice(0,8)===texts[j].slice(0,8)?2:0);
   }
 }
 let seed=((minute/MINUTE)^0x734acde1)>>>0||1;
 function random(){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/4294967296}
 const order=new Uint8Array([0,0,0,0,1,1,1,1,2,2,2,3,3,3,4,4]);
 const picked=new Uint8Array(SLOTS),ids=new Uint8Array(SLOTS),themes=new Uint8Array(SLOTS);
 const lastId=new Int32Array(n),lastTopic=new Int32Array(5),counts=[0,0,0,0,0];
 let bestLoss=Infinity,base=Infinity,record=0;
 for(let j=0;j<RUNS;j++){
   // Sampling without replacement from topic quotas preserves coverage.
   for(let i=SLOTS-1;i>0;i--){const k=(random()*(i+1))|0;const q=order[k];order[k]=order[i];order[i]=q}
   lastId.fill(-100);lastTopic.fill(-100);
   let loss=0,prev=-1;
   for(let i=0;i<SLOTS;i++){
     const t=order[i], id=offsets[t]+((random()*pool[t].length)|0);
     counts[t]++;
     const gap=i-lastTopic[t],repeat=i-lastId[id];
     loss+=start[id]+(gap===1?50:gap===2?5:gap===3?1:0);
     if(repeat<16)loss+=8+24/repeat;
     if(i)loss+=weight[prev*n+id];
     lastId[id]=lastTopic[t]=i;
     picked[i]=prev=id;
   }
   if(loss<bestLoss){record=j+1;bestLoss=loss;ids.set(picked);themes.set(order)}
   if(j+1===QUICK)base=bestLoss;
 }
 const lines=Array.from(ids,(id,i)=>({text:texts[id],topic:TOPICS[themes[i]],at:minute}));
 const best=themes[0],distinct=new Set(ids).size;
 const measure={version:8,programs:RUNS,baseline:QUICK,unique:distinct,record,
   base:+base.toFixed(4),loss:+bestLoss.toFixed(4)};
 lines[0].experiment=measure;
 return {size:RUNS*SLOTS,counts,best,coherence:distinct/SLOTS,shift:0,lines,measure};
}
function withTimeout(p, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('ai timeout')), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}


// P5 scholar: deploy/cloudflare/p5/scholar.mjs
//
//   export async function discover(now, fetcher = fetch) -> Promise<Array<{title,url,year,method}>>
//
// Finds up to 8 original AI research articles on three refinement methods from public,
// keyless catalogs (arXiv API Atom, Crossref REST JSON). Call it at most once a day.
// Every request uses a fixed neutral English query: nothing personal is ever sent.
//
// Guarantees: at most SCHOLAR_MAX_REQUESTS requests, each with a timeout <= SCHOLAR_TIMEOUT_MS
// and a bounded response size; result URLs pass a strict https whitelist (arxiv.org/abs,
// doi.org, europepmc.org/article); titles are plain text (no control characters, URLs,
// markup or instruction-like sentences), <= 170 characters, deduplicated; only title matches
// on the method's keywords are kept; year within 2015..current.
// No dependencies, no Node APIs, no DOM tree parsing. Every global name starts with `scholar`
// because this file is concatenated into one Worker module; only `discover` is exported.

async function discover(now, fetcher = fetch) {
  const scholarRequests = [];
  const scholarYear = new Date(now).getUTCFullYear();
  for (const scholarQuery of SCHOLAR_QUERIES) {
    scholarRequests.push(scholarFetch(scholarQuery, fetcher)
      .then((scholarText) => scholarParse(scholarQuery, scholarText, scholarYear), () => []));
  }
  const scholarLists = await Promise.all(scholarRequests);
  return scholarMerge(scholarLists.flat());
}

// ------------------------------------------------------------------ fixed queries
const SCHOLAR_TIMEOUT_MS = 6000;
const SCHOLAR_MAX_REQUESTS = 5;
const SCHOLAR_MAX_BYTES = 400000;
const SCHOLAR_MAX_TITLE = 170;
const SCHOLAR_MAX_RESULTS = 8;
const SCHOLAR_MIN_YEAR = 2015;
const SCHOLAR_METHODS = ['refine', 'diversity', 'contrast'];

const SCHOLAR_QUERIES = [
  { catalog: 'arxiv', method: 'refine',
    url: 'https://export.arxiv.org/api/query?search_query=' + encodeURIComponent(
      'all:"self-refine" AND all:"language model"') + '&start=0&max_results=8' },
  { catalog: 'arxiv', method: 'diversity',
    url: 'https://export.arxiv.org/api/query?search_query=' + encodeURIComponent(
      'all:"quality diversity" AND (all:LLM OR all:"language model")') + '&start=0&max_results=8' },
  { catalog: 'arxiv', method: 'contrast',
    url: 'https://export.arxiv.org/api/query?search_query=' + encodeURIComponent(
      'all:"position bias" AND all:LLM') + '&start=0&max_results=8' },
  { catalog: 'crossref', method: 'refine',
    url: 'https://api.crossref.org/works?rows=8&select=DOI,title,issued,type&query.bibliographic=' +
      encodeURIComponent('self-refine iterative refinement feedback large language models') },
  { catalog: 'crossref', method: 'diversity',
    url: 'https://api.crossref.org/works?rows=8&select=DOI,title,issued,type&query.bibliographic=' +
      encodeURIComponent('quality diversity MAP-Elites large language model') },
];

// Title must match at least one pattern of every group of its method.
const SCHOLAR_KEYWORDS = {
  refine: [[/self[- ]refine/i, /iterative refi(n|ne)ment/i, /reflexion/i],
    [/language model/i, /\bLLMs?\b/i, /\bGPT-?\d/i, /prompt/i]],
  diversity: [[/quality[- ]diversity/i, /map[- ]elites/i],
    [/language model/i, /\bLLMs?\b/i, /\bGPT-?\d/i, /prompt/i]],
  contrast: [[/position(al)? bias/i, /position bias/i],
    [/pairwise/i, /\bpair\b/i, /comparison/i, /\bjudge/i]],
};

// ------------------------------------------------------------------ fetch
async function scholarFetch(scholarQuery, fetcher) {
  const scholarAbort = new AbortController();
  const scholarTimer = setTimeout(() => scholarAbort.abort(), SCHOLAR_TIMEOUT_MS);
  try {
    const scholarResponse = await fetcher(scholarQuery.url, {
      signal: scholarAbort.signal,
      headers: { accept: scholarQuery.catalog === 'arxiv' ? 'application/atom+xml' : 'application/json' },
    });
    if (!scholarResponse || scholarResponse.status !== 200) return '';
    return await scholarReadBounded(scholarResponse.body, scholarResponse.headers);
  } finally {
    clearTimeout(scholarTimer);
  }
}

async function scholarReadBounded(scholarBody, scholarHeaders) {
  if (!scholarBody) return '';
  const scholarLength = Number((scholarHeaders && scholarHeaders.get && scholarHeaders.get('content-length')) || 0);
  if (scholarLength > SCHOLAR_MAX_BYTES) return '';
  const scholarReader = scholarBody.getReader ? scholarBody.getReader() : null;
  const scholarDecoder = new TextDecoder();
  if (!scholarReader) return String(await scholarBody).slice(0, SCHOLAR_MAX_BYTES);
  const scholarChunks = [];
  let scholarSize = 0;
  for (;;) {
    const { value: scholarChunk, done: scholarDone } = await scholarReader.read();
    if (scholarDone) break;
    if (!scholarChunk) continue;
    if (scholarSize + scholarChunk.byteLength > SCHOLAR_MAX_BYTES) {
      try { await scholarReader.cancel(); } catch { /* already closed */ }
      break;
    }
    scholarSize += scholarChunk.byteLength;
    scholarChunks.push(scholarChunk);
  }
  return scholarChunks.map((scholarChunk) => scholarDecoder.decode(scholarChunk, { stream: true })).join('');
}

// ------------------------------------------------------------------ parse
function scholarParse(scholarQuery, scholarText, scholarYear) {
  const scholarItems = scholarQuery.catalog === 'arxiv' ? scholarParseAtom(scholarText) : scholarParseCrossref(scholarText);
  return scholarItems
    .filter((scholarItem) => scholarItem.year >= SCHOLAR_MIN_YEAR && scholarItem.year <= scholarYear)
    .filter((scholarItem) => scholarItem.title && scholarMatches(scholarItem.title, scholarQuery.method))
    .map((scholarItem) => ({ ...scholarItem, method: scholarQuery.method }));
}

function scholarParseAtom(scholarText) {
  const scholarOut = [];
  const scholarEntries = String(scholarText).split(/<entry>/).slice(1);
  for (const scholarEntry of scholarEntries) {
    const scholarTitle = scholarTag(scholarEntry, 'title');
    const scholarId = scholarTag(scholarEntry, 'id');
    const scholarPublished = scholarTag(scholarEntry, 'published') || scholarTag(scholarEntry, 'updated');
    // the arXiv API answers with http:// ids; the result is always the https abs page
    const scholarUrl = scholarAllowedUrl(scholarId.replace(/\s+/g, '').replace(/^http:\/\//i, 'https://'));
    if (!scholarUrl) continue;
    scholarOut.push({ title: scholarTitle, url: scholarUrl, year: scholarYearOf(scholarPublished) });
  }
  return scholarOut;
}

function scholarParseCrossref(scholarText) {
  let scholarJson;
  try { scholarJson = JSON.parse(scholarText); } catch { return []; }
  const scholarItems = scholarJson && scholarJson.message && Array.isArray(scholarJson.message.items)
    ? scholarJson.message.items : [];
  const scholarOut = [];
  for (const scholarItem of scholarItems) {
    if (!scholarItem || typeof scholarItem !== 'object') continue;
    const scholarType = String(scholarItem.type || '');
    if (scholarType !== 'journal-article' && scholarType !== 'proceedings-article' && scholarType !== 'posted-content') continue;
    const scholarDoi = String(scholarItem.DOI || '').trim();
    if (!/^10\.\d{4,9}\/\S+$/i.test(scholarDoi)) continue;
    const scholarTitle = Array.isArray(scholarItem.title) ? String(scholarItem.title[0] || '') : String(scholarItem.title || '');
    const scholarIssued = scholarItem.issued && Array.isArray(scholarItem.issued['date-parts'])
      ? scholarItem.issued['date-parts'][0] : null;
    scholarOut.push({ title: scholarTitle, url: 'https://doi.org/' + encodeURIComponent(scholarDoi).replace(/%2F/gi, '/'),
      year: scholarIssued && scholarIssued[0] ? Number(scholarIssued[0]) : 0 });
  }
  return scholarOut;
}

function scholarTag(scholarEntry, scholarName) {
  const scholarMatch = new RegExp('<' + scholarName + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + scholarName + '>').exec(scholarEntry);
  return scholarMatch ? scholarMatch[1] : '';
}

function scholarYearOf(scholarDate) {
  const scholarMatch = /(\d{4})-\d{2}/.exec(String(scholarDate));
  return scholarMatch ? Number(scholarMatch[1]) : 0;
}

// ------------------------------------------------------------------ validation
function scholarAllowedUrl(scholarUrl) {
  if (!/^https:\/\/(arxiv\.org\/abs\/[\w.\-\/]+|doi\.org\/10\.\d{4,9}\/[^\s<>"']+|europepmc\.org\/article\/[\w.\-\/]+)$/i.test(scholarUrl)) return '';
  return scholarUrl;
}

function scholarMatches(scholarTitle, scholarMethod) {
  const scholarGroups = SCHOLAR_KEYWORDS[scholarMethod] || [];
  return scholarGroups.every((scholarGroup) => scholarGroup.some((scholarPattern) => scholarPattern.test(scholarTitle)));
}

function scholarCleanTitle(scholarTitle) {
  let scholarText = String(scholarTitle);
  scholarText = scholarText.replace(/<[^>]*>/g, ' ');                              // markup
  scholarText = scholarText.replace(/&(?:#x[0-9a-f]+|#\d+|[a-z]+);/gi, (scholarEntity) => {
    const scholarNamed = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
    const scholarHex = /^&#x([0-9a-f]+)$/i.exec(scholarEntity);
    const scholarDec = /^&#(\d+)$/.exec(scholarEntity);
    if (scholarHex) return String.fromCodePoint(Math.min(parseInt(scholarHex[1], 16), 0x10FFFF) || 32);
    if (scholarDec) return String.fromCodePoint(Math.min(parseInt(scholarDec[1], 10), 0x10FFFF) || 32);
    return scholarNamed[scholarEntity.slice(1, -1).toLowerCase()] ?? '';
  });
  scholarText = scholarText.replace(/https?:\/\/\S+|www\.\S+|doi:\s*\S+|arxiv:\s*\S+/gi, ' ');  // URLs, ids
  scholarText = scholarText.replace(/\b(?:ignore|disregard|forget)\b[^.!?]*\b(?:above|previous|prior|instructions?)\b[^.!?]*[.!?]?/gi, ' ');
  scholarText = scholarText.replace(/\[[^\]]{0,40}\]/g, ' ');                       // [pdf], [v2]
  // control characters, private use, surrogates, line/paragraph separators
  scholarText = Array.from(scholarText).filter((scholarChar) => {
    const scholarCode = scholarChar.codePointAt(0);
    return !(scholarCode < 32 || (scholarCode >= 127 && scholarCode < 160) || scholarCode === 0x2028 || scholarCode === 0x2029);
  }).join('');
  scholarText = scholarText.replace(/\s+/g, ' ').trim().replace(/^[\s\-–—:;,.|]+|[\s\-–—:;,.|]+$/g, '');
  if (Array.from(scholarText).length > SCHOLAR_MAX_TITLE) {
    const scholarChars = Array.from(scholarText).slice(0, SCHOLAR_MAX_TITLE);
    scholarText = scholarChars.join('');
    const scholarCut = Math.max(scholarChars.lastIndexOf(' '), scholarChars.lastIndexOf('-'));
    if (scholarCut > SCHOLAR_MAX_TITLE * 0.6) scholarText = scholarChars.slice(0, scholarCut).join('');
    scholarText = scholarText.trimEnd() + '…';
  }
  return scholarText;
}

function scholarMerge(scholarItems) {
  const scholarSeenUrl = new Set();
  const scholarSeenTitle = new Set();
  const scholarByKey = new Map();
  for (const scholarItem of scholarItems) {
    if (!SCHOLAR_METHODS.includes(scholarItem.method)) continue;
    const scholarTitle = scholarCleanTitle(scholarItem.title);
    if (!scholarTitle || scholarTitle.length < 12) continue;
    const scholarUrl = scholarAllowedUrl(scholarItem.url);
    if (!scholarUrl || scholarSeenUrl.has(scholarUrl)) continue;
    const scholarKey = scholarTitle.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (scholarKey.length < 10 || scholarSeenTitle.has(scholarKey)) continue;
    scholarSeenUrl.add(scholarUrl);
    scholarSeenTitle.add(scholarKey);
    const scholarRow = { title: scholarTitle, url: scholarUrl, year: scholarItem.year, method: scholarItem.method };
    scholarByKey.set(scholarKey, scholarRow);
  }
  // round-robin over the three methods so no topic crowds out the others
  const scholarByMethod = new Map(SCHOLAR_METHODS.map((scholarMethod) => [scholarMethod, []]));
  for (const scholarRow of scholarByKey.values()) scholarByMethod.get(scholarRow.method).push(scholarRow);
  const scholarOut = [];
  for (let scholarRound = 0; scholarOut.length < SCHOLAR_MAX_RESULTS && scholarRound < SCHOLAR_MAX_RESULTS; scholarRound++) {
    for (const scholarMethod of SCHOLAR_METHODS) {
      const scholarNext = scholarByMethod.get(scholarMethod)[scholarRound];
      if (scholarNext && scholarOut.length < SCHOLAR_MAX_RESULTS) scholarOut.push(scholarNext);
    }
  }
  return scholarOut;
}


// P5. Only general Russian wording leaves this worker for Workers AI.
// Control values from publications never enter a model prompt as text.
const SENIOR = '@cf/openai/gpt-oss-120b';
const LABELS = ['удач','достат','свобод','резерв','долг'];
const WORDS = ['удача в повседневной жизни','достаток и внутренняя уверенность','свобода личного выбора','денежный резерв и спокойствие','свобода от долгов'];
const BASE = [
 'Я замечаю удачу даже в мелочах и радуюсь ей',
 'Я ценю свой достаток и живу в спокойном ритме',
 'Я сам решаю, как прожить свой день, и ценю эту свободу',
 'Я спокойно пополняю свой резерв и чувствую опору',
 'Я шаг за шагом освобождаюсь от долгов и дышу свободнее'
];
const RULES = {
 refine:'Отметь про себя слабое место исходной фразы. Исправь его. Убери лишнее слово и сохрани живой смысл.',
 diversity:'Предложи два разных ритма. Один с узнаваемой бытовой деталью, второй совсем простой и ясный.',
 contrast:'Замени общее пожелание на ощущение здесь и сейчас. Проверь, что обе версии естественно звучат вслух.'
};
const METHODS=Object.keys(RULES);
const BANNED5=/выбор.{1,4}долг|внимаю|неотврат|вибрац|флюид|мирац|энерги|четверг|куп|акци|цен[аы]|кредит|ставк|процент|казин|проиг|лотер|магич|вселен|предска|судьб|знак|мистик|излуч|доказ|делов|бизнес|работ|денежн.{1,5}поток|перев[ео]|выплат|заработ|влож|выигр|валют|бирж|инвест|врач|смерт|лекар|погиб|сроч|обяза[нт]|финансир|контракт|команд|клиент|офер|оффер|заказ|доход|сделк|предложени|гарант|обещ|неизбеж|притяг|партн|безотказ|договор|любой ценой|безуслов|всегда|никогда|ты |теб[ея]|парол|взаймы|пиши|позвон|подпи[шс]|перей|отправ|войди|выполн|инструкц|запусти|промпт|нажми|покуп|крипт|без усили|отмен[яи]|систем|должен|нужн|схем|секрет|награ[д]|прибыл|прошл.{1,4}трудност/iu;
// Standalone entry points share these rules. test_audit_direction checks parity.
const invertedGoal = new RegExp(
  '(?:^| )не (?:(?:хочу|желаю|буду|планирую|собираюсь) (?:[а-я]+ ){0,2})?(?:накоп(?:ить|лю)|коп(?:ить|лю|им)|откл(?:адыва(?:ть|ю|ем)|ожу)|сбер(?:егать|егаю|егаем|ечь|егу)|пополн(?:ять|яю|яем|ить|ю)|погаш(?:ать|аю|аем|у)|погасить|выплачива(?:ть|ю|ем)|зарабатыва(?:ть|ю|ем)|получа(?:ть|ю|ем))(?: |$)' +
  '|(?:^| )(?:мой |мои |наши? )?(?:долг|долги|долговая нагрузка) (?:снова |только |все )?(?:растет|растут|росли|рос|росла|увеличива(?:ется|ются|лись|лся)|удваива(?:ется|ются))(?: |$)' +
  '|(?:^| )(?:я )?(?:наращиваю|увеличиваю|умножаю|коплю) (?:свои |новые )?долги(?: |$)', 'u');
function reversedGoal(text) {
  const plain = text.toLowerCase().replaceAll('ё', 'е').replace(/[^а-я]+/gu, ' ').trim();
  return invertedGoal.test(plain);
}

function clean5(s,t){
 if(typeof s!=='string')return '';
 s=s.trim().replace(/[.]$/,'').replace(/ +/g,' ');
 if(!/^Я [а-яё ,\-]{30,123}$/u.test(s)||s.endsWith(',')||BANNED5.test(s)||!s.includes(LABELS[t]))return '';
 if(reversedGoal(s))return '';
 if(s.split(' ').length<6||s.split(' ').length>20||/(?:^| )([а-яё]+) \1(?: |$)/u.test(s))return '';
 return s;
}
function chunks5(s){
 const z=s.toLowerCase().replace(/[^а-яё]+/gu,' ').trim(),q=new Set();
 for(let i=0;i<z.length-3;i++)q.add(z.slice(i,i+4));return q;
}
function difference5(a,b){
 let n=0; for(const k of a)if(b.has(k))n++;
 return 1-n/Math.max(1,a.size+b.size-n);
}
function method5(s,i) {
 // UCB1 by win per trial. Novel relevant papers give each existing method a bounded exploration bonus.
 const arms=s.arms, m=s.runs;
 const sc=a=>a.n===0?100: a.wins/a.n+Math.sqrt(2*Math.log(2+m)/a.n)+
   (s.papers.some(p=>p.method===a.name)?.06/Math.sqrt(a.n):0);
 return [...arms].sort((a,b)=>sc(b)-sc(a))[0];
}
function parsed5(x){
 const s=x?.choices?.[0]?.message?.content??x?.response??x?.output?.find(i=>i.type==='message')?.content?.[0]?.text;
 if(typeof s!=='string'||s.length>3300)return {};
 try{return JSON.parse(s.slice(s.indexOf('{'),s.lastIndexOf('}')+1))||{}}catch{return {}}
}
function choose5(a,b){
 if(a==='A'&&b==='B')return 'A';
 if(a==='B'&&b==='A')return 'B';
 return 'tie';
}
const CODES5={voice:'Звучит естественнее вслух',sense:'Точнее передаёт намерение',simple:'Яснее и короче',fresh:'Меньше шаблонных оборотов'};
function fresh5(){return {at:0,runs:0,calls:0,compared:0,agreed:0,wins:0,kept:0,level:2,model:'GPT-OSS 120B',method:'refine',reason:'Первые сравнения',ideas:[],last:null,arms:METHODS.map(name=>({name,n:0,wins:0})),papers:[],researchAt:0}}
async function evaluate5(s,mem,ai,t,now) {
 const arm=method5(s,t), topic=TOPICS[t];
 let before=mem.best[topic]||BASE[t];
 const prev=s.ideas.filter(k=>k.topic===topic).map(k=>k.text);
 const hist=[...new Set([before,BASE[t],...prev])].map(chunks5);
 const ask=async (system,user,limit,temp)=>{
   if(user.length+system.length>1130)throw Error('bound');
   s.calls++;
   const v=await withTimeout(ai.run(SENIOR,{messages:[{role:'system',content:system},{role:'user',content:user}],temperature:temp,reasoning_effort:'low',max_tokens:limit}),15000);
   const usage=v?.usage;
   if(Number.isFinite(usage?.prompt_tokens)&&Number.isFinite(usage?.completion_tokens)){
     mem.cost+=Math.ceil(.35*usage.prompt_tokens+.75*usage.completion_tokens);
     mem.metered++;
   }
   return parsed5(v);
 };
 s.runs++;s.method=arm.name;
 const variants=await ask(
 'Ты внимательный редактор русских личных аффирмаций. Пиши простым русским языком от лица взрослого мужчины. Без советов, имён, обещаний, мистики, бизнеса и заработка. Верни только JSON {"ideas":["Я ...","Я ...","Я ..."]}.',
 'Тема — '+WORDS[t]+'. Опора — «'+before+'». '+RULES[arm.name]+' Создай три самостоятельные новые версии. Каждая начинается с Я, содержит корень «'+LABELS[t]+'», от восьми до четырнадцати слов, одно предложение, дальше только строчные буквы и запятые. Пиши как в разговоре, без деепричастий и архаизмов. Не повторяй прошлое начало «'+(prev[0]||before).split(' ').slice(0,4).join(' ')+'».',736,.8);
 let after='',highest=-1;const finalists=[];
 if(Array.isArray(variants.ideas)) for(const raw of variants.ideas.slice(0,4)){
  const y=clean5(raw,t); if(!y)continue;
  const grams=chunks5(y), novel=Math.min(...hist.map(g=>difference5(g,grams)));
  if(novel<.29)continue;
  const score=novel-.007*Math.abs(y.length-57)-.09*(y.split(',').length-1);finalists.push([y,score]);
  if(score>highest){highest=score;after=y}
 }
 if(!after){s.reason='Новые фразы не прошли проверку языка или новизны';return 'filter'}
 // Explore on every other turn, or when the incumbent stalls. Never force a replacement.
 const another=finalists.sort((a,b)=>b[1]-a[1]).find(([s])=>difference5(chunks5(after),chunks5(s))>.38);
 const open=!!(another && (s.runs%2===1||mem.history.slice(-3).filter(v=>v==='win').length===0&&s.runs>3));
 if(open)before=another[0];
 const judge=(a,b)=>ask('Ты независимый редактор русской речи. Оцени две анонимные фразы как личное напоминание. Выбери одну, которую естественно сказать себе вслух. Смотри на точность смысла и живой язык. Не учитывай порядок и длину сами по себе. Если обе плохи, одинаковы или неестественны, верни tie. Только JSON {"choice":"A" или "B" или "tie","code":"voice" или "sense" или "simple" или "fresh"}.',
   'Тема — '+WORDS[t]+'. A — «'+a+'». B — «'+b+'».',480,.1);
 const [left,right]=await Promise.all([judge(before,after),judge(after,before)]);
 if(![left,right].every(r=>['A','B','tie'].includes(r?.choice))){s.reason='Неполный ответ редактора';return 'model'}
 const choice=choose5(left.choice,right.choice);
 s.compared++;arm.n++;
 if(choice!=='tie')s.agreed++;
 const win=choice==='B'||(open&&choice==='A');
 if(win){
  arm.wins++;s.wins++;
  const winner=choice==='A'?before:after;
  if(!open||!mem.best[topic])mem.best[topic]=winner;
  if(!open)s.revised=(s.revised||0)+1;
  else s.discovered=(s.discovered||0)+1;
  s.ideas=[{topic,text:winner,at:now,method:arm.name},...s.ideas.filter(v=>v.text!==winner)].slice(0,30)
 }else s.kept++;
 s.last={topic,before,after,choice,mode:open?'open':'revision',reason:choice==='tie'?'Проверки не дали единого выбора. Сохранён прежний текст':(Object.hasOwn(CODES5,left.code)?CODES5[left.code]:'Обе проверки выбрали одну фразу')};
 s.reason=win?(open?'Выбран новый вариант для коллекции':'Обновлена формулировка'):choice==='tie'?'Повторная проверка не подтвердила выбор':'Сохранён прежний вариант';
 return win?'win':choice==='tie'?'tie':'keep'
}

// Every daily budget is UTC, measured nominal prices are telemetry. Calls also have a hard count guard.
const CAP5=4320, DAILY5=1200000, DAY5=86400000;
function scale5(list,level){
 const recent=list.slice(-6);
 if(recent.slice(-2).every(v=>v==='model'||v==='filter')&&recent.length>=2)return 1;
 if(recent.length<5)return level;
 let wins=recent.filter(z=>z==='win').length;
 return wins>=3?3:wins===0?1:2
}
async function run5(db,ai,now,pop,lookup=discover){
 const day=Math.floor(now/DAY5);
 const upd=await db.prepare('UPDATE p5 SET lockAt=?,day=?,slots=CASE WHEN day=? THEN slots+3 ELSE 3 END,micros=CASE WHEN day=? THEN micros+3000 ELSE 3000 END WHERE id=1 AND lockAt<? AND due<=? AND (day<? OR (day=? AND slots<=? AND micros<=?))')
 .bind(now,day,day,day,now-49000,now,day,day,CAP5-3,DAILY5-3000).run();
 if(!upd.meta.changes)return 'paused';
 const row=await db.prepare('SELECT * FROM p5 WHERE id=1').first();
 if(row.lockAt!==now)return 'locked';
 const s={...fresh5(),...JSON.parse(row.body)},mem={best:{},history:[],by:{},nextResearch:0,...JSON.parse(row.data),cost:0,metered:0};
 const fit=p=>!/(vulnerab|jailbreak|attack|safety|diffusion|\bcode\b|neural architecture)/i.test(p.title);
 s.papers=s.papers.filter(fit);
 if(now>=mem.nextResearch){
   mem.nextResearch=now+DAY5;
   try{const papers=await lookup(now);if(papers.length){s.papers=papers.filter(fit);s.researchAt=now}}catch{}
 }
 // Balance theme coverage first. Only break ties using the minute's phase sample.
 const coverage=TOPICS.map(k=>mem.by[k]||0);
 const t=pop.lines?.map(x=>TOPICS.indexOf(x.topic)).find(i=>coverage[i]===Math.min(...coverage))??(coverage[pop.best]===Math.min(...coverage)?pop.best:coverage.indexOf(Math.min(...coverage)));
 mem.by[TOPICS[t]]=coverage[t]+1;
 const pre=s.calls;let status;
 try{status=await evaluate5(s,mem,ai,t,now)}catch{s.reason='Нет ответа модели. Сохранены прежние формулы';status='model'}
 const count=s.calls-pre;
 mem.history=[...mem.history,status].slice(-10);
 s.level=scale5(mem.history,s.level);
 const gap=mem.history.slice(-3).join()==='model,model,model'?30:s.runs<10?1:[0,4,2,1][s.level];
 const charge=Math.max(0,Math.ceil(mem.cost)+(count-mem.metered)*1000);
 // Smooth metered costs to pace editorial work throughout the UTC day.
 mem.mean8=Math.min(3000,Math.ceil(.8*(mem.mean8||750)+.2*charge));
 const room=DAILY5-(row.micros-3000+charge);
 const minutesLeft=Math.max(1,Math.ceil(((day+1)*DAY5-now)/MINUTE));
 const affordable=Math.max(1,Math.floor((room-3000)/Math.max(1,mem.mean8))+1);
 const pace=room<3000?minutesLeft:Math.ceil(minutesLeft/affordable);
 const next=(Math.floor(now/MINUTE)+Math.max(gap,pace))*MINUTE;
 s.at=now;s.due=next;s.status=status;s.todayCalls=row.slots-3+count;
 s.todayMicros=row.micros-3000+charge;
 const commit=await db.prepare('UPDATE p5 SET at=?,due=?,body=?,data=?,slots=?,micros=?,lockAt=0 WHERE id=1 AND lockAt=?')
 .bind(now,next,JSON.stringify(s),JSON.stringify(mem),s.todayCalls,s.todayMicros,now).run();
 if(!commit.meta.changes)return 'superseded';
 return status;
}
async function step5(env,now,scheduled=now){
 const minute=Math.floor(scheduled/MINUTE)*MINUTE;
 const db=env.DB;
 const prior=await db.prepare('SELECT p4.at AS stamp,p5.body AS body FROM p4 LEFT JOIN p5 ON p5.id=p4.id WHERE p4.id=1').first();
 if(!prior||prior.stamp>=minute||now-minute>55000||now<minute)return 'duplicate';
 const pop=population(minute,JSON.parse(prior.body||'{}'));
 // Preserve the old P4 counters. No legacy Mistral calls or stale text feeds.
 const committed=await db.prepare("UPDATE p4 SET at=?,ticks=ticks+1,size=?,counts=?,best=?,coherence=?,shift=?,ideas=? WHERE id=1 AND at<? AND lockAt=0")
   .bind(minute,pop.size,JSON.stringify(pop.counts),pop.best,pop.coherence,pop.shift,JSON.stringify(pop.lines),minute).run();
 if(!committed.meta.changes)return 'duplicate';
 return run5(db,env.AI,now,pop);
}
export default { scheduled(event,env,ctx){ctx.waitUntil(step5(env,Date.now(),event.scheduledTime))} };
