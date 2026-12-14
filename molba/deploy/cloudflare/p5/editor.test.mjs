import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
const script=fs.readFileSync(new URL('worker.mjs',import.meta.url),'utf8')+'\nexport {run5,choose5,scale5,clean5,fresh5,TOPICS,step5};'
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
 assert.equal(d.read().slots,1);d.db.exec('UPDATE p5 SET slots=720');assert.equal(await m.run5(d,fake('B','A'),T+120000,{best:0}),'paused');
 d.db.exec('UPDATE p5 SET slots=12,micros=180000');assert.equal(await m.run5(d,fake('B','A'),T+120000,{best:0}),'paused')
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
