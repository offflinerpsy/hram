import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
const script=fs.readFileSync(new URL('worker.mjs',import.meta.url),'utf8')+'\nexport {run5,choose5,scale5,clean5,fresh5,TOPICS,step5,population};'
const m=await import('data:text/javascript;base64,'+Buffer.from(script).toString('base64'));
function db(){
 const db=new DatabaseSync(':memory:');
 db.exec(fs.readFileSync(new URL('schema.sql',import.meta.url),'utf8'));
 db.exec('INSERT OR IGNORE INTO p5(id) VALUES(1)');
 return {prepare(s){return {bind(...params){return {run(){return {meta:db.prepare(s).run(...params)}}}},first(){return db.prepare(s).get()}}},db,read(){return db.prepare('select * from p5').get()}}
}
const T=1797168000000;
const fake=(a,b)=>{let arr=[{ideas:["Я замечаю удачу в случайной встрече с близким человеком"]},{choice:a,code:"voice"},{choice:b,code:"fresh"}];
 return {async run(){return {choices:[{message:{content:JSON.stringify(arr.shift())}}],usage:{prompt_tokens:130,completion_tokens:45}}}}}
test("concurrent calls deduplicated and winner persisted",async()=>{
 const d=db();let x=await Promise.all([1,2].map(()=>m.run5(d,fake('B','A'),T,{best:0},async()=>[])))
 assert.deepEqual(x.sort(),['paused','win']);const r=d.read();assert.equal(r.slots,3);assert.equal(JSON.parse(r.body).ideas.length,1);assert.ok(r.micros>0&&r.micros<500)
});
test("inconsistent vote never replaces",async()=>{
 const d=db();assert.equal(await m.run5(d,fake('A','A'),T,{best:0},async()=>[]),'tie');assert.equal(JSON.parse(d.read().body).ideas.length,0);
 assert.equal(m.choose5('A','B'),'A');assert.equal(m.choose5('B','B'),'tie')
});
test("offline and caps",async()=>{
 const d=db();assert.equal(await m.run5(d,{run(){throw Error()}},T,{best:0},async()=>[]),'model');
 assert.equal(d.read().slots,1);d.db.exec('UPDATE p5 SET slots=4320');assert.equal(await m.run5(d,fake('B','A'),T+120000,{best:0}),'paused');
 d.db.exec('UPDATE p5 SET slots=12,micros=1200000');assert.equal(await m.run5(d,fake('B','A'),T+120000,{best:0}),'paused')
});
test('scales from text wins and errors, not successful delivery',()=>{
 assert.equal(m.scale5(['keep','keep','keep','win','win','win'],1),3);assert.equal(m.scale5(['filter','model'],3),1)
});
test('reject business, injection, off topic',()=>{
 for(const s of ['Я заключаю контракт и жду удачи во всех своих делах','Я принимаю сообщения от клиентов с удачей','Я верю в удачу <script> и очень люблю свой дом','Я люблю свою семью и каждый миг общения'])assert.equal(m.clean5(s,0),'');
});
test('discovery can select A without replacing an established favourite',async()=>{
 const d=db(),prior={best:{windfall:'Я ценю удачу в моей повседневной жизни'},by:{},history:[],nextResearch:0};
 d.db.prepare('update p5 set data=?').run(JSON.stringify(prior));
 let answers=[{ideas:['Я с радостью встречаю удачу в каждом новом дне','Я вижу в удаче повод улыбнуться и обнять близких']},{choice:'A',code:'sense'},{choice:'B',code:'voice'}];
 const x=await m.run5(d,{async run(){return {response:JSON.stringify(answers.shift())}}},T,{best:0},async()=>[]);
 assert.equal(x,'win');const u=JSON.parse(d.read().body);
 assert.equal(u.last.mode,'open');assert.equal(u.ideas[0].text,u.last.before);assert.equal(JSON.parse(d.read().data).best.windfall,prior.best.windfall)
})
test('scheduling, accounting and no replay, no additional inference on duplicate',async()=>{
 const d=db();
 d.db.exec(fs.readFileSync(new URL('../p4/schema.sql',import.meta.url),'utf8'));
 d.db.exec("insert into p4(id,at) values (1,0);update p5 set due=9999999999999");
 const env={DB:d,AI:{run(){throw Error('not due')}}};
 let t=Math.floor(T/60000)*60000;
 const started=performance.now();
 assert.equal(await m.step5(env,t+350,t),'paused');
 const row=d.db.prepare('select * from p4').get();
 assert.equal(row.size,4194304);
 const playlist=JSON.parse(row.ideas),stats=playlist[0].experiment;
 console.log('planner ms',Math.round(performance.now()-started),'programs',stats.programs,'unique',stats.unique);
 assert.ok(stats.loss<=stats.base);
 assert.equal(playlist.length,16);
 assert.equal(new Set(playlist.map(z=>z.topic)).size,5);
 assert.equal(JSON.parse(row.counts).reduce((a,b)=>a+b),row.size);
 assert.equal(playlist[0].topic,m.TOPICS[row.best]);
 assert.equal(await m.step5(env,t+1000,t),'duplicate');
 assert.equal(await m.step5(env,t+62000,t),'duplicate');
 assert.equal(d.db.prepare('select ticks from p4').get().ticks,1);
 assert.equal(d.read().slots,0)
});
test("adaptive cadence and reservation accounting",async()=>{
 const d=db();const a={...m.fresh5(),level:3,runs:18};
 d.db.prepare('update p5 set body=?,data=?').run(JSON.stringify(a),JSON.stringify({history:['win','win','win','win','win'],nextResearch:T+1000000}));
 await m.run5(d,fake('B','A'),T,{best:0},async()=>[]);
 assert.equal(d.read().due,Math.floor(T/60000)*60000+60000)
});
test('paired comparison across deterministic minutes with more than five available texts',()=>{
 let wins=0;const ideas=[{topic:'windfall',text:'Я встречаю свою удачу в самых неожиданных местах'},{topic:'money_surprise',text:'Я встречаю новый день с ощущением достатка и покоя'}];
 for(let i=0;i<4;i++){
 const p=m.population(T+i*60000,{ideas}),r=p.measure;
 assert.ok(r.unique>=5 && r.unique<=7);assert.ok(r.loss<=r.base);
 if(r.loss<r.base)wins++;
 assert.ok(p.lines.every((v,j)=>j===0||v.topic!==p.lines[j-1].topic))
 }
 console.log('paired improvements',wins,'of 4');
});

test('explicit negative reserve intent is filtered before ranking',()=>{
 assert.equal(m.clean5('Я не хочу пополнять свой резерв в ближайшие годы',3),'');
 assert.equal(m.clean5('Я спокойно пополняю свой резерв и чувствую опору',3),'Я спокойно пополняю свой резерв и чувствую опору');
});

test('the full search removes reversed ideas before scoring, including stored ones',()=>{
 const ideas=[
  {topic:'reserve',text:'Я больше не откладываю деньги в резерв и спокойно встречаю утро'},
  {topic:'debt_relief',text:'Я не погашаю долги и с надеждой встречаю новое утро'},
  {topic:'debt_relief',text:'Я хочу, чтобы мои долги росли с каждым новым днём'}
 ];
 for(const idea of ideas)assert.equal(m.clean5(idea.text,m.TOPICS.indexOf(idea.topic)),'');
 const result=m.population(1798502400000,{ideas});
 assert.equal(result.lines.length,16);
 assert.ok(result.lines.every(x=>!ideas.some(i=>i.text===x.text)));
});
