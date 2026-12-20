const themes = [
 ['Силы','Я замечаю усталость и даю себе передышку.','Я выбираю посильный темп и оставляю силы на завтра.','Я могу начать с короткой прогулки или отдыха.'],
 ['Внимание','Я выбираю одно дело и даю ему десять спокойных минут.','Я записываю отвлекающие мысли и возвращаюсь к главному.','Мне достаточно увидеть один следующий шаг.'],
 ['Устойчивость','Я могу испытывать тревогу и всё же принимать взвешенные решения.','Я отделяю то, что знаю, от того, чего опасаюсь.','Я могу попросить поддержки, когда мне трудно.'],
 ['Эмоции','Я замечаю, что чувствую, и не тороплю себя.','Мне можно остановиться и перевести дух.','Я оставляю в этом дне место для того, что мне нравится.'],
 ['Идеи','Какие две знакомые мне вещи можно соединить впервые?','Как бы я решил эту задачу, если бы у меня был только час?','Какую свою недавнюю находку я мог бы применить в новом деле?'],
 ['Возможности','Я замечаю неожиданные возможности и проверяю их.','Я открыт новым знакомствам и интересным предложениям.','Я замечаю, где мой опыт может принести пользу.']
];
export function plan(slot) {
 const lines=themes.map(([title,...phrases],i)=>[title,phrases[(slot+Math.floor(slot/3**(i+1))+i)%3]]);
 return lines;
}
export async function tick(db,now){
 const slot=Math.floor(now/900000), at=slot*900000;
 const rows=(await db.prepare("SELECT name,at FROM current WHERE name IN ('memory','swarm','p5','personal')").all()).results;
 const stamps=Object.fromEntries(rows.map(r=>[r.name,r.at]));
 const swarm=await db.prepare("SELECT at,body FROM current WHERE name='swarm'").first();
 let sample=null;
 if(swarm && now>=swarm.at && now-swarm.at<100000){
  const raw=await new Response(new Blob([Uint8Array.from(atob(swarm.body),c=>c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
  const mac=raw.network?.mac, linux=raw.network?.linux;
  if(mac?.status==='live' && linux?.status==='live' && [mac.rate,linux.rate,mac.readings,linux.readings].every(Number.isSafeInteger))
   sample={at:swarm.at,rate:mac.rate+linux.rate,readings:mac.readings+linux.readings};
 }
 const prior=await db.prepare('SELECT body FROM hram_focus_v1 ORDER BY slot DESC LIMIT 1').first();
 const prev=prior && JSON.parse(prior.body).sample;
 let error=null;
 if(prev && sample && sample.at-prev.at>=30000 && sample.at-prev.at<=150000 && sample.readings>=prev.readings)
  error=sample.readings-prev.readings-Math.round(prev.rate*(sample.at-prev.at)/60000);
 const data=JSON.stringify({at,lines:plan(slot),checked:now,stamps,sample,error});
 await db.batch([db.prepare("INSERT INTO hram_focus_v1(slot,checked,body) VALUES(?,?,?) ON CONFLICT(slot) DO UPDATE SET checked=excluded.checked,body=excluded.body WHERE excluded.checked>checked").bind(slot,now,data),db.prepare("DELETE FROM hram_focus_v1 WHERE slot<?").bind(slot-2880)]);
}
export default {async scheduled(event,env){await tick(env.DATA,Date.now())}};
