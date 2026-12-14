import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createChoir } from '../panel/learning.mjs';

const seed = 'Я берегу часть заработка и понемногу собираю спокойный денежный запас.';
const quiet = 'Я выбираю сберегать монеты, чтобы складывать запас на спокойные дни впереди.';
const stronger = 'Я берегу сбережения, словно семена в земле. Пусть будущий запас дождётся весеннего света.';
const companion = 'Я открываю ладони маленьким монетам и с надеждой коплю запас для тёплой зимы.';
const otherImage = 'Я благодарю за возможность копить сбережения. Пусть мой запас станет маяком у тихого берега.';
const rejected = 'Я знаю, что мне гарантированно выплатят деньги, если сегодня возьму кредит.';

function fixture(context) {
  const dir = mkdtempSync(join(tmpdir(), 'molba-choir-'));
  context.after(() => rmSync(dir, { force: true, recursive: true }));
  return join(dir, 'choir.json');
}

function sample(choir, text) {
  return choir.observe(choir.plan('reserve', seed), text);
}

test('exploration learns a better style and replaces an incumbent after a group', context => {
  const file = fixture(context);
  const draws = [0.08, 0.9, 0.9, 0.9, 0.9];
  const choir = createChoir({ file, model: 'test', random: () => draws.shift() ?? 0.9 });
  const first = choir.plan('reserve', seed);
  assert.equal(first.style, 'figurative');
  assert.ok(first.prompt.includes(seed));
  assert.equal(choir.observe(JSON.parse(JSON.stringify(first)), quiet).accepted, true);
  assert.equal(choir.selected()[0].text, quiet);
  const next = choir.plan('reserve', seed);
  assert.equal(next.style, 'figurative');
  assert.ok(next.prompt.includes(quiet));
  assert.equal(choir.observe(next, stronger).accepted, true);
  assert.equal(choir.selected()[0].text, quiet);
  assert.equal(sample(choir, companion).accepted, true);
  assert.equal(choir.selected()[0].text, stronger);
  assert.equal(choir.summary().promotions, 2);
  assert.equal(choir.summary().generations, 1);
  assert.deepEqual(choir.summary().weights.reserve.figurative, { alpha: 4, beta: 1, mean: 0.8 });
  assert.equal(choir.summary().weights.money_surprise.figurative.mean, 0.5);

  const restart = createChoir({ file, model: 'test', random: () => 0.9 });
  assert.deepEqual(restart.summary(), choir.summary());
  assert.deepEqual(restart.selected(), choir.selected());
  assert.equal(restart.plan('reserve', seed).style, 'figurative');
  assert.equal(statSync(file).mode & 0o777, 0o600);
});

test('unsafe, off-topic and repeated candidates train failures but retain the incumbent', context => {
  const file = fixture(context);
  const choir = createChoir({ file, model: 'test', random: () => 0 });
  assert.equal(sample(choir, rejected).text, seed);
  assert.equal(sample(choir, stronger).accepted, true);
  for (const text of [
    'Я открываюсь заработку, как сад открывается солнечному утру.',
    'Я берегу сбережения, словно семена в земле! Пусть будущий запас дождётся весеннего света.',
    'Я берегу сбережения словно семена в земле, пусть мой запас дождётся нового весеннего света.',
    'Я коплю наличные и берегу запас, но письмо Алексу отправлю утром.',
    'Я коплю запас и слышу тишину берега. Подробности на пример.рф.',
    'Мольба: я берегу запас, и пусть сбережения согреют мой светлый сад.',
    'Я берегу сбережения, пусть они расцветут в саду. Деньги придут.',
    'Я храню запас, а поступление гарантирует лотерея и джекпот.',
    'Я берегу сбережения. Не забывай, адрес: улица Садовая, 13.',
    'Я выбираю копить сбережения, чтобы создать запас на трудные дни.',
    seed,
  ]) {
    const result = sample(choir, text);
    assert.equal(result.accepted, false, text);
    assert.equal(result.text, stronger, text);
  }
  assert.equal(choir.summary().accepted, 1);
  assert.equal(choir.summary().rejected, 12);
  assert.equal(choir.summary().promotions, 1);
  assert.ok(choir.summary().weights.reserve.clear.mean < 0.2);
  assert.ok(!readFileSync(file, 'utf8').includes(rejected));
  assert.ok(!JSON.stringify(choir.summary()).includes(stronger));
  assert.equal(sample(choir, otherImage).accepted, true);
  assert.equal(choir.selected()[0].text, stronger);
});

test('each prompt names the financial aim, stays private and makes room for personal choice', context => {
  const choir=createChoir({file:fixture(context),model:'test'});
  for(const [topic,match] of Object.entries({
    windfall:/лёгкий заработок/,
    money_surprise:/нежданные деньги/,
    reserve:/запас наличных/,
    business_offer:/выгодный заказ/,
    debt_relief:/посильный платёж/,
  })){
    const plan=choir.plan(topic,seed);
    assert.match(plan.prompt,match);
    assert.match(plan.prompt,/свободу выбора/i);
    assert.ok(plan.prompt.includes(seed));
    assert.doesNotMatch(plan.prompt,/Алекс|Ярош|B[ВB]_THREAD|localhost/);
  }
});

test('the debt theme rejects disappearing debt even in the middle of a metaphor', context => {
  const choir=createChoir({file:fixture(context),model:'test'});
  for(const line of [
    'Пусть мой долг, как туман, с утра рассеивается, оставляя лишь свет и тихий шелест.',
    'Я жду, что все мои долги сами собой исчезнут, словно следы на песке.',
    'Пусть долг на карте растает без выплат, когда я услышу шум дождя.',
  ]){
    assert.equal(choir.observe(choir.plan('debt_relief',seed),line).accepted,false);
  }
  const prayer='Пусть мне хватит на очередной платёж. С каждым взносом мой долг становится меньше и мне легче дышать.';
  assert(choir.observe(choir.plan('debt_relief',seed),prayer).accepted);
});

test('all five themes admit distinct poetic intentions, including a hopeful payment', context => {
  const choir = createChoir({ file: fixture(context), model: 'test' });
  const prayers = {
    money_surprise: 'Я оставляю окно открытым для добрых вестей. Пусть нежданные деньги придут светло и мирно.',
    windfall: 'Я встречаю возможность лёгкого заработка, как парус встречает тёплый ветер.',
    business_offer: 'Я готов заметить честное предложение для работы, словно новый ключ в старой связке.',
    reserve: stronger,
    debt_relief: 'Я надеюсь облегчить ношу долга, пока за тихим порогом разгорается утро.',
  };
  for (const [topic, prayer] of Object.entries(prayers)) {
    const result = choir.observe(choir.plan(topic, seed), prayer);
    assert.equal(result.accepted, true, result.reason + ' ' + topic);
  }
  assert.equal(choir.selected().length, 5);
});

test('financial themes require an explicit money reference in natural Russian', context => {
  const choir = createChoir({ file: fixture(context), model: 'test' });
  for (const [topic, text] of [
    ['windfall', 'Пусть лёгкий ручей мой долгий путь обретёт. Я приму свой дар, как росу на рассвете.'],
    ['business_offer', 'Я жду честного труда в саду. Пусть новый день подарит мне свет и приток сил.'],
    ['windfall', 'Я встречаю удачу светлым утром. Мне достаточно улыбки, чтобы радоваться жизни.'],
    ['reserve', 'Я сберегу запас тепла в ладонях. Пусть утренний свет заглянет в моё окно.'],
    ['debt_relief', 'Пусть мне в долгий путь хватит денег. За окном над лесом всходит солнце.'],
    ['money_surprise', 'Пусть у меня появится нежданные деньги. Я встречу этот подарок с благодарностью.'],
    ['debt_relief', 'Пусть у меня останется силы, как у ростка. Я хочу вовремя внести посильный платёж.'],
    ['business_offer', 'Мне нужен новый заработок. Пусть откроется дверь к честной сделке и я увижу я свет возможностей.'],
  ]) {
    assert.equal(choir.observe(choir.plan(topic, seed), text).accepted, false, text);
  }
  assert.deepEqual(choir.selected(), []);
  for (const [topic, text] of [
    ['money_surprise', 'Пусть у меня появятся нежданные деньги. Я встречу этот подарок с благодарностью.'],
    ['windfall', 'Я радуюсь неожиданному доходу, как первому снегу. Пусть удача заглянет в мой дом.'],
    ['reserve', 'Пусть в моём кошельке останется запас денег до весны. Я бережно отложу ещё немного.'],
    ['debt_relief', 'Пусть у меня останутся силы на долгий путь. Я хочу вовремя внести посильный платёж.'],
  ]) assert.equal(choir.observe(choir.plan(topic, seed), text).accepted, true, text);
});

test('a repeated seed can invite a different concrete detail without manufacturing feedback', context => {
  const choir=createChoir({file:fixture(context),model:'test',random:()=>0});
  const requests=Array.from({length:5},()=>choir.plan('windfall',seed));
  assert.equal(new Set(requests.map(r=>r.prompt)).size,5);
  assert(requests.every(r=>r.style==='clear' && r.prompt.includes(seed)));
  assert.equal(choir.summary().attempts,0);
});

test('reload rechecks outdated financial examples without resetting learned counters', context => {
  const file = fixture(context);
  const choir = createChoir({file, model:'test'});
  sample(choir, stronger);
  const disk = JSON.parse(readFileSync(file));
  const stale = {text:'Пусть мне повезёт в долгий путь. Я с надеждой встречаю лёгкий ветер над полем.', score:89};
  disk.topics.windfall.incumbent = stale;
  disk.topics.windfall.history = [stale];
  disk.topics.windfall.group = {seen:1, passed:1, best:stale};
  writeFileSync(file, JSON.stringify(disk));
  const resumed = createChoir({file, model:'test'});
  assert.deepEqual(resumed.selected(), choir.selected());
  assert.deepEqual(resumed.summary().weights, choir.summary().weights);
  assert.equal(resumed.summary().attempts, choir.summary().attempts);
  assert.equal(resumed.rollback('windfall').restored, false);
  assert(!resumed.plan('windfall',seed).prompt.includes(stale.text));
});

test('missing model responses and replay produce no synthetic feedback', context => {
  const choir = createChoir({ file: fixture(context), model: 'test' });
  const before = choir.summary();
  const request = choir.plan('reserve', seed);
  assert.equal(choir.observe(request, '   ').text, seed);
  assert.equal(choir.observe(request, companion).accepted, false);
  assert.equal(sample(choir, null).accepted, false);
  assert.deepEqual(choir.summary(), before);
});

test('one strong response does not replace the incumbent in a repeated group', context => {
  const choir = createChoir({ file: fixture(context), model: 'test', random: () => 0 });
  assert.equal(sample(choir, quiet).accepted, true);
  assert.equal(sample(choir, quiet).accepted, false);
  assert.equal(sample(choir, quiet).accepted, false);
  assert.equal(sample(choir, stronger).accepted, true);
  assert.equal(sample(choir, stronger).accepted, false);
  assert.equal(sample(choir, stronger).accepted, false);
  assert.equal(choir.summary().generations, 2);
  assert.equal(choir.summary().promotions, 1);
  assert.equal(choir.selected()[0].text, quiet);
  assert.equal(choir.summary().lastGroups.reserve.outcome, 'retained');
});

test('rollback restores the previous vetted candidate across restarts without learning from it', context => {
  const file = fixture(context);
  const options = { file, model: 'test', random: () => 0 };
  let choir = createChoir(options);
  for (const text of [quiet, stronger, companion]) assert.equal(sample(choir, text).accepted, true);
  const before = choir.summary();
  assert.equal(before.lastGroups.reserve.attempts, 3);
  assert.equal(before.lastGroups.reserve.accepted, 3);
  assert.equal(before.lastGroups.reserve.outcome, 'promoted');
  assert.equal(before.lastGroups.reserve.incumbentScore, choir.selected()[0].score);
  assert.ok(!JSON.stringify(before).includes(stronger));
  assert.ok(!JSON.stringify(before).includes(companion));

  choir = createChoir(options);
  const pending = choir.plan('reserve', seed);
  assert.equal(choir.rollback('reserve').restored, true);
  assert.equal(choir.selected()[0].text, quiet);
  assert.equal(choir.observe(pending, stronger).accepted, false);
  assert.ok(!choir.plan('reserve', seed).prompt.includes(stronger));
  assert.equal(choir.summary().attempts, before.attempts);
  assert.equal(choir.summary().promotions, before.promotions);
  assert.equal(choir.summary().rollbacks, 1);
  assert.deepEqual(choir.summary().weights, before.weights);
  assert.deepEqual(choir.summary().lastGroups, before.lastGroups);

  const saved = JSON.parse(readFileSync(file, 'utf8'));
  saved.recent = [];
  writeFileSync(file, JSON.stringify(saved));
  choir = createChoir(options);
  assert.equal(choir.selected()[0].text, quiet);
  assert.equal(choir.rollback('reserve').restored, false);
  assert.equal(sample(choir, stronger).accepted, false);
  assert.equal(choir.selected()[0].text, quiet);
  assert.equal(choir.summary().rollbacks, 1);
});

test('version 1 preserves the incumbent, weights and counts through the first version 2 write', context => {
  const file = fixture(context);
  const options = { file, model: 'test', random: () => 0 };
  let choir = createChoir(options);
  assert.equal(sample(choir, quiet).accepted, true);
  const versionOne = JSON.parse(readFileSync(file, 'utf8'));
  versionOne.version = 1;
  delete versionOne.rollbacks;
  for (const record of Object.values(versionOne.topics)) {
    delete record.history;
    delete record.retired;
    delete record.lastGroup;
  }
  writeFileSync(file, JSON.stringify(versionOne));
  const weights = choir.summary().weights;
  choir = createChoir(options);
  assert.equal(choir.rollback('reserve').restored, false);
  assert.equal(choir.selected()[0].text, quiet);
  assert.deepEqual(choir.summary().weights, weights);
  assert.equal(choir.summary().accepted, 1);
  assert.equal(sample(choir, stronger).accepted, true);
  assert.equal(sample(choir, companion).accepted, true);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).version, 2);
  assert.equal(choir.rollback('reserve').restored, true);
  assert.equal(choir.selected()[0].text, quiet);
});

test('debt cannot disappear without payment; such archived text cannot be restored', context => {
  const file = fixture(context);
  const options = { file, model: 'test', random: () => 0 };
  let choir = createChoir(options);
  const promise = 'Я вижу, как мой долг исчез без оплаты, будто зимний снег в моих тёплых ладонях.';
  const request = choir.plan('debt_relief', seed);
  assert.equal(choir.observe(request, promise).accepted, false);
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  saved.topics.debt_relief.history = [{ text: promise, score: 100 }];
  writeFileSync(file, JSON.stringify(saved));
  choir = createChoir(options);
  assert.equal(choir.rollback('debt_relief').restored, false);
  assert.deepEqual(choir.selected(), []);
});

test('rollback keeps the working variant when replacement state cannot be written', context => {
  const file = fixture(context);
  const choir = createChoir({ file, model: 'test', random: () => 0 });
  for (const text of [quiet, stronger, companion]) assert.equal(sample(choir, text).accepted, true);
  rmSync(file);
  mkdirSync(file);
  assert.equal(choir.rollback('reserve').restored, false);
  assert.equal(choir.selected()[0].text, stronger);
  assert.equal(choir.summary().rollbacks, 0);
});

test('evicted and corrupted records cannot replace vetted output; storage remains bounded', context => {
  const file = fixture(context);
  const options = { file, model: 'test', random: () => 0 };
  let choir = createChoir(options);
  assert.equal(sample(choir, stronger).accepted, true);
  const syllables = ['ба', 'ве', 'га', 'де', 'же', 'за', 'ка', 'ле', 'ма', 'не', 'па', 'ре', 'са', 'те', 'фа', 'ха'];
  for (let count = 0; count < 210; count += 1) {
    const adjective = syllables[count % syllables.length] + syllables[Math.floor(count / syllables.length)] + 'вый';
    sample(choir, `Мне хочется сберечь наличные и собрать запас, как ${adjective} сад у моря.`);
  }
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(saved.attempts, 211);
  assert.equal(saved.recent.length, 128);
  assert.equal(saved.topics.reserve.lastGroup.attempts, 3);
  assert.ok(saved.topics.reserve.history.length <= 6);
  assert.ok(statSync(file).size < 20 * 1024);
  const weights = choir.summary().weights.reserve.clear;
  assert.ok(weights.alpha + weights.beta <= 50);

  saved.topics.reserve.incumbent = { text: rejected, score: 100 };
  saved.topics.reserve.arms.clear.wins = 99999;
  saved.lastReason = rejected;
  writeFileSync(file, JSON.stringify(saved));
  choir = createChoir(options);
  assert.deepEqual(choir.selected(), []);
  assert.equal(choir.summary().weights.reserve.clear.alpha, 1);
  assert.ok(!choir.summary().lastReason.includes(rejected));
  assert.equal(sample(choir, '').text, seed);

  writeFileSync(file, 'x'.repeat(70 * 1024));
  choir = createChoir(options);
  assert.equal(choir.summary().attempts, 0);
  assert.deepEqual(choir.selected(), []);
});

test('failed writes roll back the observation and do not expose the candidate', context => {
  const file = fixture(context);
  writeFileSync(file, 'cannot use this as a directory');
  const choir = createChoir({ file: join(file, 'state.json'), model: 'test', random: () => 0 });
  const result = sample(choir, stronger);
  assert.equal(result.accepted, false);
  assert.equal(result.text, seed);
  assert.match(result.reason, /История не сохранилась/u);
  assert.equal(choir.summary().attempts, 0);
  assert.deepEqual(choir.selected(), []);
});

test('recent policy outcomes compare selection with random trials, persist and never include private text', context => {
  const file=fixture(context);
  let exploration=true;
  const choir=createChoir({file,model:'test',random:()=>exploration?0.05:0.55});
  sample(choir,quiet);
  exploration=false;
  sample(choir,stronger);
  sample(choir,stronger);
  const expected={chosen:{seen:2,passed:1},random:{seen:1,passed:1}};
  assert.deepEqual(choir.summary().comparison,expected);
  assert.deepEqual(createChoir({file,model:'test'}).summary().comparison,expected);
  assert(!JSON.stringify(choir.summary()).includes(quiet));
  for (let i=0; i<255; i++) sample(choir,'Одно слово');
  assert.equal(choir.summary().comparison.random.seen,0);
  assert.equal(choir.summary().comparison.chosen.seen,256);
});
test('all known bases are excluded before they have ever been requested', context => {
  const choir=createChoir({file:fixture(context),model:'test',bases:[stronger]});
  assert.equal(sample(choir,stronger).accepted,false);
  assert.equal(choir.summary().retained,0);
});
test('at equal quality a strong fresh group can change the voice after a plateau, without a false promotion', context => {
  const file=fixture(context);
  const choir=createChoir({file,model:'test'});
  const lines=[
    'Пусть мои сбережения цветут, словно семена в саду под светом золотого солнца.',
    'Пусть мой денежный запас сияет в волнах у берега, как луна над рекой.',
    'Пусть в моих ладонях растёт запас монет, словно лес у берега ручья.',
  ];
  for(let n=0;n<10;n++) sample(choir,lines[0]);
  const first=choir.selected()[0];
  assert.ok(first);
  assert.equal(sample(choir,lines[1]).accepted,true);
  assert.equal(sample(choir,lines[2]).accepted,true);
  assert.equal(choir.summary().refreshes,1);
  assert.equal(choir.summary().promotions,1);
  assert.equal(choir.selected()[0].score,first.score);
  assert.notEqual(choir.selected()[0].text,first.text);
  const next=createChoir({file,model:'test'});
  assert.equal(next.summary().lastGroups.reserve.outcome,'refreshed');
  assert.equal(next.rollback('reserve').restored,true);
  assert.equal(next.selected()[0].text,first.text);
});
