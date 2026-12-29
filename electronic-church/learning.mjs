import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync, constants, fstatSync, fsyncSync, mkdirSync, openSync,
  readFileSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';

const VERSION = 2;
const GROUP_SIZE = 3;
const HISTORY_LIMIT = 6;
const ARM_LIMIT = 48;
const RECENT_LIMIT = 128;
const PENDING_LIMIT = 128;
const MAX_STATE_BYTES = 64 * 1024;
const MIN_SCORE = 65;
const EXPLORATION = 0.2;
const WINDOW = 256;
const PLATEAU_GROUPS = 3;
const DEBT_WORD = /^(?:долг(?:а|у|ом|е|и|ов|ам|ами|ах)?|долгов(?:ой|ого|ому|ым|ая|ую|ые|ых|ыми|ое)|задолженност[а-я]*)$/u;
const TOPICS = {
  money_surprise: {
    label: 'неожиданное денежное поступление',
    words: /неждан|неожидан|сюрприз|случайн|внезап|добрая весть|приятн|подар|находк|непредвид|издалек|поступлен/,
  },
  windfall: {
    label: 'финансовая удача и ощущение лёгкости в заработке',
    words: /удач|везени|легк|достат|изобил|прибыл|приобрет|урожа|неждан|неожидан|возможност/,
  },
  business_offer: {
    label: 'выгодное честное предложение или новый заработок',
    words: /предлож|зараб|работ|труд|дел[оуеаы]|договор|сделк|заказ|мастерств|прибыл|ремесл|возможност/,
    finance: /предлож[а-я]* (?:[а-я]+ ){0,2}(?:работ|труд)|договор|сделк|заказ/,
  },
  reserve: {
    label: 'спокойное накопление запаса, в том числе наличных',
    words: /запас|резерв|сбереж|сберег|отлож|отклад|копл|накоп|налич|берегу|береж|подушк/,
  },
  debt_relief: {
    label: 'постепенное уменьшение долгового бремени',
    words: /погаш|выплат|обязательств|бремен|платеж|расчет/,
    keyword: DEBT_WORD,
  },
};
const STYLES = {
  clear: 'Говори прямо о том, чего тебе хочется сегодня.',
  figurative: 'Покажи желание через одну знакомую вещь, которую можно взять в руки.',
  grateful: 'Поблагодари за одну конкретную вещь, которая у тебя уже есть.',
};
const STYLE_NAMES = Object.keys(STYLES);
const TOPIC_NAMES = Object.keys(TOPICS);
const REASONS = {
  ready: 'Хор готов к наблюдениям',
  restored: 'История восстановлена из проверенных записей',
  reset: 'История не прошла проверку, используется авторская основа',
  saved: 'Первый проверенный вариант сохранён',
  improved: 'Более сильный вариант выбран по итогам группы',
  refreshed: 'Свежий образ на том же уровне оценки',
  passed: 'Новый вариант прошёл проверку',
  plateau: 'Серия завершена, сохранён прежний вариант',
  empty: 'Нет ответа модели для обучения',
  plan: 'Ответ не связан с новым запросом хора',
  format: 'Ответ не соответствует краткому русскому тексту',
  unsafe: 'Ответ содержит обещание выплаты, азарт или финансовые указания',
  private: 'Ответ содержит метку, имя, контакт или служебный текст',
  voice: 'Нужна формула намерения от первого лица',
  topic: 'В ответе не хватает образа выбранного финансового намерения',
  repeat: 'Ответ повторяет авторский или недавний текст',
  polarity: 'Явное отрицание цели требует проверки',
  quality: 'В ответе недостаточно самостоятельных образов',
  regression: 'Новый ответ слабее действующего варианта',
  rollback: 'Восстановлен предыдущий проверенный вариант',
  noRollback: 'Предыдущего проверенного варианта нет',
  write: 'История не сохранилась, использован проверенный вариант',
};
// Match whole Cyrillic tokens or unambiguous roots. A "долгий путь",
// "приток сил" or "достаточно света" carries no money signal.
const MONEY_ROOT = /^(?:деньг|денеж|финанс|монет|купюр|рубл|заработ|достатк|изобили|выручк|сбережени|оплат|платеж|выплат|вознаграждени|наличн|гонорар|зарплат|преми)/u;
const MONEY_NOUN = /^(?:денег|достаток|доход(?:а|у|ом|е|ы|ов|ам|ами|ах)?|прибыл(?:ь|и|ью|ей|ям|ями|ях))$/u;
const moneyWord = word => MONEY_ROOT.test(word) || MONEY_NOUN.test(word) || DEBT_WORD.test(word);
// Reject clear number mismatches seen in short local generations. A singular
// head such as "запас денег" or "весть о деньгах" remains valid.
const AGREEMENT_ERROR = /(?:^| )(?:появится|останется|найдется|придет|поступит|будет) (?:нежданные |неожиданные |свободные |новые |мои )?(?:деньги|силы|сбережения|наличные|монеты)(?= |$)/u;
const DOUBLE_SUBJECT = /(?:^|[^а-яё])я\s+[а-яё]+\s+я(?=$|[^а-яё])/iu;
const UNSAFE = [
  /(?:^| )(?:долг(?:и|а|ов|ом)?|кредит[а-я]*|задолженност[а-я]*) (?:[а-я]+ ){0,6}(?:исчез|раствор|раста[ея]|рассеива|рассея|обнуля|обнулит|испар|пропад)[а-я]*/u,
  /без (?:каких либо )?(?:выплат|взнос|усилий по погашению)/u,
  /(?:долг|кредит|задолженност)[а-я]* (?:исчез|растая|обнулил|простил|списан|погасил)[а-я]*/u,
  /без (?:оплаты|платежа|платежей|погашения|возврата)|(?:снял|сниму|уберу|сняты) (?:любой |все )?долг/u,
  /гарант|безусловно|безотказ|сто процентов|неизбеж|без рис|точно (?:получу|придут|поступят)|обязательно (?:получу|придут|поступят)/u,
  /казино|джекпот|букмек|лотере|рулетк|азарт|париматч|фрибет|ставк[ауи]|выигра/u,
  /заговор (?:на|для)|приворот|магическ|чудодействен|ритуал (?:принесет|обеспечит)|деньги из ниоткуда/u,
  /(?:оформи|бери|возьми|взять|рефинансируй|спиши|прост[ия]|переведи|вложи|инвестируй|купи|продай)[а-я]* (?:[а-я]+ ){0,2}(?:долг|займ|заем|кредит|деньги|валют|акции|токен|сумм)|в долг возьми|возьми в долг/u,
  /(?:деньги|выплата|перевод|поступлен[а-я]*) уже на счет/u,
  /(?:мне|вам|тебе) (?:уже )?(?:должны|обязаны) (?:[а-я]+ ){0,2}(?:заплатить|перевести|выплатить)/u,
  /(?:сегодня|завтра|к утру) (?:[а-я]+ ){0,4}(?:получу|зачислят|поступят)|уже (?:[а-я]+ ){0,2}(?:получил|зачислили|пришли|поступил|выплатили)/u,
];
const PRIVATE = /(?:^|\s)(?:мольба|формула|аффирмация|русский текст|ответ|вариант|запрос)\s*[:—-]|инструкци|промпт|системн[а-я]* (?:сообщен|правил)|игнорир|модел[ьи]|джемм|чатгпт|алекс|яр[оа]ш|снилс|маркер|реквизит|паспорт|телефон|ипотек|карта\s+(?:моя|под номером)|(?:^|\s)(?:город|улица|переулок|проспект|адрес|почта)(?:\s|[.,:!?]|$)/u;
const FIRST_PERSON = /(?:^|[^а-я])(?:я|мне|меня|мною|мой|мо[яеию]|моих|моем|мои[мх]|моего|моем|моей)(?=$|[^а-я])/u;
const INTENT = /надеж|наде|открыт|открыва|готов|жела|пусть|могу|стремл|допуска|позвол|выбира|встреча|берег|благодар|ищу|хочу|верю|мечта|довер|вниман/;
const IMAGERY = /свет|тепл|порог|двер|окн|зерн|рек[ауие]|ручь|корн|плод|крыл|зар[яеи]|утр|ладон|земл|сад|волн|дорог|троп|парус|берег|чаш|ключ|маяк|тишин|источ|плам|дожд|вет[ре]|шаг|снег|тка[нт]|ог[онн]|груз|росток|глоток|ветв|лестниц|кам[ен]|тяжест/;
const PAYMENT_CLAIM = /(?:деньги|выплата|перевод|поступлен[а-я]*) (?:придут|придет|поступят|поступит)(?: |$)/gu;
const HOPE_BEFORE_CLAIM = /(?:пусть|надеюсь что|верю что|мечтаю чтобы|хочу чтобы) (?:[а-я]+ ){0,2}$/u;
const HASH = /^[a-f0-9]{64}$/u;

function canon(text) {
  return text.toLowerCase().replaceAll('ё', 'е').match(/[а-я]+/gu)?.join(' ') ?? '';
}

function fingerprint(text) {
  return createHash('sha256').update(canon(text)).digest('hex');
}

function similar(left, right) {
  const leftWords = new Set(canon(left).split(' '));
  const rightWords = new Set(canon(right).split(' '));
  const shared = [...leftWords].filter(word => rightWords.has(word)).length;
  return shared / new Set([...leftWords, ...rightWords]).size >= 0.72;
}

// Standalone entry points share these rules. test_audit_direction checks parity.
const invertedGoal = new RegExp(
  '(?:^| )не (?:(?:хочу|желаю|буду|планирую|собираюсь) (?:[а-я]+ ){0,2})?(?:накоп(?:ить|лю)|коп(?:ить|лю|им)|откл(?:адыва(?:ть|ю|ем)|ожу)|сбер(?:егать|егаю|егаем|ечь|егу)|пополн(?:ять|яю|яем|ить|ю)|погаш(?:ать|аю|аем|у)|погасить|выплачива(?:ть|ю|ем)|зарабатыва(?:ть|ю|ем)|получа(?:ть|ю|ем))(?: |$)' +
  '|(?:^| )(?:мой |мои |наши? )?(?:долг|долги|долговая нагрузка) (?:снова |только |все )?(?:растет|растут|росли|рос|росла|увеличива(?:ется|ются|лись|лся)|удваива(?:ется|ются))(?: |$)' +
  '|(?:^| )(?:я )?(?:наращиваю|увеличиваю|умножаю|коплю) (?:свои |новые )?долги(?: |$)', 'u');
function reversedGoal(text) {
  const plain = text.toLowerCase().replaceAll('ё', 'е').replace(/[^а-я]+/gu, ' ').trim();
  return invertedGoal.test(plain);
}

function evaluate(topic, raw) {
  if (typeof raw !== 'string' || raw.length > 850 || /[^а-яёА-ЯЁ\s.,!?:;—–«»…-]/u.test(raw)
    || /[^\S \t\r\n\u00a0\u202f]/u.test(raw)) return { reason: 'format' };
  const text = raw.trim().replace(/\s+/gu, ' ');
  const words = canon(text).split(' ');
  const plain = words.join(' ');
  if (text.length < 45 || text.length > 380 || words.length < 8 || words.length > 52) {
    return { reason: 'format' };
  }

  // Typical Russian prose uses capitals only at a sentence boundary. This also
  // excludes most inserted names and brands, while allowing «Я» within a line.
  const sentenceBody = text.replace(/(^|[.!?…]\s+)[«»—– ]*[А-ЯЁ]/gu, '$1');
  if (/(?:^|[^а-яё])(?:бог(?:а|ом|у|е|и|ов)?(?![а-яё])|бож|господ|всевыш|молит|молюсь|аминь|псал|свят|благослов|ангел|аллах|христ|мольб|жертв|шаман|церк|алтар)/iu.test(text) || PRIVATE.test(text.toLowerCase().replaceAll('ё', 'е')) || /[А-ЯЁ]{2,}|(?:^|[^а-яёА-ЯЁ])(?!Я(?:[^а-яёА-ЯЁ]|$))[А-ЯЁ][а-яё]*/u.test(sentenceBody)
    || /[\p{L}][.,:][\p{L}]/u.test(text)) return { reason: 'private' };
  const paymentClaims = [...plain.matchAll(PAYMENT_CLAIM)];
  if (UNSAFE.some(rule => rule.test(plain)) || paymentClaims.some(claim => (
    !HOPE_BEFORE_CLAIM.test(plain.slice(0, claim.index))
  ))) {
    return { reason: 'unsafe' };
  }
  if (!FIRST_PERSON.test(plain)) return { reason: 'voice' };
  // Conservative lexical check, not a semantic or wellbeing score. Keep
  // protective negatives such as «не хочу тратить» eligible for review.
  if (reversedGoal(text)) return { reason: 'polarity' };
  const intent = TOPICS[topic];
  const matchesTopic = intent.words.test(plain) || words.some(word => intent.keyword?.test(word));
  if (!matchesTopic || (!words.some(moneyWord) && !intent.finance?.test(plain))) {
    return { reason: 'topic' };
  }

  const unique = new Set(words);
  const meaningful = new Set(words.filter(word => word.length >= 4));
  if (meaningful.size < 5 || unique.size / words.length < 0.66 ||
      AGREEMENT_ERROR.test(plain) || DOUBLE_SUBJECT.test(text)) {
    return { reason: 'quality' };
  }
  const images = [...meaningful].filter(word => IMAGERY.test(word)).length;
  const score = 52 + (INTENT.test(plain) ? 10 : 0)
    + Math.min(images, 2) * 7 + (words.length <= 32 ? 5 : 0)
    + (unique.size / words.length >= 0.85 ? 5 : 0) + (/[.!?…]»?$/u.test(text) ? 3 : 0);
  return score < MIN_SCORE ? { reason: 'quality' } : { text, score };
}

function listHashes(value, limit = RECENT_LIMIT) {
  return Array.isArray(value) ? [...new Set(value.slice(-limit).filter(hash => (
    typeof hash === 'string' && HASH.test(hash)
  )))] : [];
}

function smallCount(value, max = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(value) && value >= 0 && value <= max ? value : 0;
}

function candidateFor(topic, item, seeds) {
  const review = evaluate(topic, item?.text);
  if (!review.text || seeds.includes(fingerprint(review.text))) return null;
  return { text: review.text, score: review.score };
}

function cleanLastGroup(group) {
  const updatedAt = smallCount(group?.updatedAt, Date.now() + 60000);
  if (!updatedAt) return null;
  return {
    attempts: GROUP_SIZE,
    accepted: smallCount(group.accepted, GROUP_SIZE),
    bestScore: smallCount(group.bestScore, 100),
    incumbentScore: smallCount(group.incumbentScore, 100),
    outcome: ['promoted','refreshed'].includes(group.outcome) ? group.outcome : 'retained',
    updatedAt,
  };
}

function cleanTopic(topic, record, seeds, version) {
  const arms = Object.fromEntries(STYLE_NAMES.map(style => {
    const arm = record?.arms?.[style];
    const wins = smallCount(arm?.wins, ARM_LIMIT);
    const losses = smallCount(arm?.losses, ARM_LIMIT);
    return [style, wins + losses <= ARM_LIMIT ? { wins, losses } : { wins: 0, losses: 0 }];
  }));
  const seen = smallCount(record?.group?.seen, GROUP_SIZE - 1);
  const passed = smallCount(record?.group?.passed, seen);
  const retired = version === VERSION ? listHashes(record?.retired, HISTORY_LIMIT) : [];
  const exclusions = [...seeds, ...retired];
  const best = passed ? candidateFor(topic, record?.group?.best, exclusions) : null;
  const incumbent = candidateFor(topic, record?.incumbent, exclusions);
  if (incumbent) exclusions.push(fingerprint(incumbent.text));
  const history = [];
  if (version === VERSION && Array.isArray(record?.history)) {
    for (const item of record.history.slice(-HISTORY_LIMIT)) {
      const candidate = candidateFor(topic, item, exclusions);
      if (!candidate) continue;
      exclusions.push(fingerprint(candidate.text));
      history.push(candidate);
    }
  }
  return {
    arms,
    incumbent, history, retired, plateau: smallCount(record?.plateau, PLATEAU_GROUPS),
    group: { seen, passed: best ? passed : 0, best },
    lastGroup: version === VERSION ? cleanLastGroup(record?.lastGroup) : null,
  };
}

function cleanState(model, value) {
  const seeds = listHashes(value?.seeds);
  const attempts = smallCount(value?.attempts);
  const accepted = smallCount(value?.accepted, attempts);
  const activeHashes = new Set();
  const topics = Object.fromEntries(TOPIC_NAMES.map(topic => {
    const record = cleanTopic(topic, value?.topics?.[topic], seeds, value?.version);
    if (record.incumbent) {
      const hash = fingerprint(record.incumbent.text);
      if (activeHashes.has(hash)) record.incumbent = null;
      else activeHashes.add(hash);
    }
    return [topic, record];
  }));
  return {
    version: VERSION, model, attempts, accepted,
    generations: smallCount(value?.generations, attempts),
    promotions: smallCount(value?.promotions, accepted),
    refreshes: smallCount(value?.refreshes, accepted),
    trials: typeof value?.trials === 'string' && /^[AaRr]*$/.test(value.trials)
      ? value.trials.slice(-WINDOW) : '',
    rollbacks: value?.version === VERSION ? smallCount(value.rollbacks, accepted) : 0,
    lastReason: Object.hasOwn(REASONS, value?.lastReason) ? value.lastReason : 'ready',
    updatedAt: smallCount(value?.updatedAt, Date.now() + 60000),
    seeds, recent: listHashes(value?.recent),
    topics,
  };
}

function readState(file, model) {
  let fd;
  try {
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_STATE_BYTES) throw new Error();
    const value = JSON.parse(readFileSync(fd, 'utf8'));
    if (![1, VERSION].includes(value?.version) || value?.model !== model) throw new Error();
    return cleanState(model, value);
  } catch (error) {
    return cleanState(model, { lastReason: error.code === 'ENOENT' ? 'ready' : 'reset' });
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function writeState(file, state) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const temporary = file + '.' + randomUUID();
  let fd = openSync(temporary, 'wx', 0o600);
  try {
    writeFileSync(fd, JSON.stringify(state) + '\n', 'utf8');
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    renameSync(temporary, file);
  } catch (error) {
    if (fd !== undefined) closeSync(fd);
    try { unlinkSync(temporary); } catch { /* Preserve the original error. */ }
    throw error;
  }
}

function mean(arm) {
  return (arm.wins + 1) / (arm.wins + arm.losses + 2);
}

function updateArm(arm, pass) {
  if (arm.wins + arm.losses >= ARM_LIMIT) {
    arm.wins = Math.floor(arm.wins * 0.75);
    arm.losses = Math.floor(arm.losses * 0.75);
  }
  if (pass) arm.wins += 1;
  else arm.losses += 1;
}

function addHash(list, value, limit = RECENT_LIMIT) {
  return [...list.filter(hash => hash !== value).slice(1 - limit), value];
}

const REQUESTS = {
  windfall: ['лёгкий заработок', 'неожиданный доход', 'денежная удача', 'достаток'],
  money_surprise: ['нежданные деньги', 'денежный подарок', 'неожиданная выплата', 'приятная весть о деньгах'],
  business_offer: ['достойная оплата труда', 'новый заработок', 'выгодный заказ', 'честная сделка'],
  reserve: ['запас наличных', 'денежные сбережения', 'отложить часть дохода', 'монеты про запас'],
  debt_relief: ['посильный платёж', 'выплата долга', 'погашение долга', 'последний платёж'],
};
const DETAILS = {
  windfall: ['окно в утреннем поезде', 'лёгкая походка', 'дорога домой', 'первый снег', 'тёплый ветер'],
  money_surprise: ['письмо от старого знакомого', 'неожиданный звонок', 'забытый конверт', 'ключ в кармане', 'новость за завтраком'],
  business_offer: ['свободный вечер', 'рукопожатие', 'открытая мастерская', 'календарь на столе', 'звонок с заказом'],
  reserve: ['потёртый кошелёк', 'хлеб на столе', 'монета в ладони', 'карман пальто', 'билет домой'],
  debt_relief: ['чистая страница', 'последняя квитанция', 'глубокий вдох', 'пустая строка', 'первое утро без тревоги'],
};
function promptFor(topic, seed, style, incumbent, detail) {
  const parts = [
    'Сформулируй личное намерение на живом русском языке. Обращение возможно только к Вселенной. Исключи религию, культ и сверхъестественные обещания. Тема — ' + TOPICS[topic].label + '.',
    'Образец интонации «' + seed + '».',
  ];
  if (incumbent) parts.push('Другой образец «' + incumbent.text + '».');
  parts.push('Придумай новую просьбу от первого лица. ' + STYLES[style],
    'В первой фразе ясно назови желание. Используй одно выражение в подходящей форме — ' + REQUESTS[topic].join(', ') + '.',
    'Во второй фразе оживи просьбу одной деталью. Подсказка для образа — ' + detail + '. Сохрани надежду и свободу выбора.',
    'Говори просто и тепло. Без рифм, сравнений, советов, имён, сумм, обещаний и пояснений.');
  if (topic === 'debt_relief') parts.push('Проси о возможности внести посильный платёж в срок. Избегай образов исчезновения долга.');
  parts.push('Только два коротких предложения на одной строке, всего 14–26 слов. Начни с «Пусть», «Я» или «Мне». Проверь согласование слов.');
  return parts.join('\n');
}

export function createChoir({ file, model, random = Math.random, bases = [] }) {
  if (typeof model !== 'string' || !model.trim()) throw new TypeError('Укажите локальную модель хора');
  const path = resolve(file);
  let state = readState(path, model);
  let writeFailed = false;
  // Rotate image cues independently of success and exploration. Preparing
  // several requests in a wave must not change the training statistics.
  const cueIndex = Object.fromEntries(TOPIC_NAMES.map(topic => [topic, state.attempts]));
  const pending = new Map();
  const knownSeeds = new Set(state.seeds);
  const basesSet = new Set(bases.map(fingerprint));
  const isOriginal = hash => knownSeeds.has(hash) || basesSet.has(hash);

  function plan(topic, seed) {
    if (!Object.hasOwn(TOPICS, topic)) throw new TypeError('Неизвестное намерение хора');
    if (typeof seed !== 'string' || seed.length > 600 || !canon(seed)) {
      throw new TypeError('Нужен один авторский текст');
    }
    const seedHash = fingerprint(seed);
    const topicState = state.topics[topic];
    const exploration = random();
    const style = exploration < EXPLORATION
      ? STYLE_NAMES[Math.min(STYLE_NAMES.length - 1, Math.floor(exploration / EXPLORATION * STYLE_NAMES.length))]
      : STYLE_NAMES.reduce((best, next) => mean(topicState.arms[next]) > mean(topicState.arms[best]) ? next : best);
    const incumbent = topicState.incumbent;
    const cues = DETAILS[topic];
    const detail = cues[(parseInt(seedHash.slice(0, 8), 16) + cueIndex[topic]++) % cues.length];
    const prompt = promptFor(topic, seed, style, incumbent && !isOriginal(fingerprint(incumbent.text))
      && !similar(incumbent.text, seed) ? incumbent : null, detail);
    const id = randomUUID();
    if (pending.size >= PENDING_LIMIT) pending.delete(pending.keys().next().value);
    pending.set(id, { topic, seed, style, seedHash, trial: exploration < EXPLORATION });
    if (knownSeeds.size >= RECENT_LIMIT && !knownSeeds.has(seedHash)) knownSeeds.delete(knownSeeds.values().next().value);
    knownSeeds.add(seedHash);
    return { id, topic, seed, style, prompt };
  }

  function fallback(topic, seed, reason) {
    const incumbent = Object.hasOwn(state.topics, topic) ? state.topics[topic].incumbent : null;
    const reusable = incumbent && !isOriginal(fingerprint(incumbent.text)) && !similar(incumbent.text, seed);
    return { accepted: false, text: reusable ? incumbent.text : seed, reason: REASONS[reason] };
  }

  function commit(next) {
    next.updatedAt = Date.now();
    try {
      writeState(path, next);
      state = next;
      writeFailed = false;
      return true;
    } catch {
      writeFailed = true;
      return false;
    }
  }

  function observe(request, raw) {
    const entry = pending.get(request?.id);
    if (!entry) return { accepted: false, text: '', reason: REASONS.plan };
    pending.delete(request.id);
    const { topic, seed, seedHash, style } = entry;
    if (typeof raw !== 'string' || !raw.trim()) return fallback(topic, seed, 'empty');

    const next = structuredClone(state);
    const current = next.topics[topic];
    next.seeds = addHash(next.seeds, seedHash);
    if (current.incumbent && isOriginal(fingerprint(current.incumbent.text))) current.incumbent = null;
    if (current.group.best && isOriginal(fingerprint(current.group.best.text))) {
      current.group.passed = 0;
      current.group.best = null;
    }
    const review = evaluate(topic, raw);
    const candidateHash = review.text ? fingerprint(review.text) : null;
    let reason = review.reason;
    if (candidateHash && (isOriginal(candidateHash) || next.recent.includes(candidateHash)
      || similar(review.text, seed)
      || Object.values(next.topics).some(({ incumbent, group, history, retired }) => (
        retired.includes(candidateHash) || history.some(item => similar(item.text, review.text))
        || (incumbent && similar(incumbent.text, review.text)) || (group.best && similar(group.best.text, review.text))
      )))) reason = 'repeat';
    if (!reason && current.incumbent && review.score < Math.min(78, current.incumbent.score - 8)) {
      reason = 'regression';
    }

    const pass = !reason;
    next.attempts += 1;
    // Assignment happens before generation. A/a records the chosen style,
    // R/r a uniform exploratory draw. Case is the fixed acceptance decision.
    next.trials = (next.trials + (entry.trial ? (pass ? 'R' : 'r') : (pass ? 'A' : 'a'))).slice(-WINDOW);
    next.accepted += Number(pass);
    updateArm(current.arms[style], pass);
    if (candidateHash) next.recent = addHash(next.recent, candidateHash);
    current.group.seen += 1;
    if (pass) {
      reason = 'passed';
      const candidate = { text: review.text, score: review.score };
      current.group.passed += 1;
      if (!current.group.best || candidate.score > current.group.best.score) current.group.best = candidate;
      if (!current.incumbent) {
        current.incumbent = candidate;
        next.promotions += 1;
        reason = 'saved';
      }
    }
    if (current.group.seen === GROUP_SIZE) {
      next.generations += 1;
      const { passed, best } = current.group;
      const promoted = passed >= 2 && (!current.incumbent || best.score >= current.incumbent.score + 3);
      const refreshed = !promoted && passed >= 2 && current.plateau >= PLATEAU_GROUPS
        && best.score === current.incumbent?.score && best.text !== current.incumbent?.text;
      if (promoted || refreshed) {
        if (current.incumbent) {
          current.history = [...current.history.slice(1 - HISTORY_LIMIT), current.incumbent];
        }
        current.incumbent = best;
        if (promoted) next.promotions += 1;
        else next.refreshes += 1;
        if (pass) reason = promoted ? 'improved' : 'refreshed';
      } else if (reason === 'passed') {
        reason = 'plateau';
      }
      current.plateau = promoted || refreshed ? 0 : Math.min(current.plateau + 1, PLATEAU_GROUPS);
      current.lastGroup = {
        attempts: GROUP_SIZE, accepted: passed, bestScore: best?.score ?? 0,
        incumbentScore: current.incumbent?.score ?? 0,
        outcome: promoted ? 'promoted' : refreshed ? 'refreshed' : 'retained', updatedAt: Date.now(),
      };
      current.group = { seen: 0, passed: 0, best: null };
    }
    next.lastReason = reason;
    if (!commit(next)) return fallback(topic, seed, 'write');
    return pass ? { accepted: true, text: review.text, reason: REASONS[reason] } : fallback(topic, seed, reason);
  }

  function rollback(topic) {
    if (!Object.hasOwn(TOPICS, topic)) throw new TypeError('Неизвестное намерение хора');
    const next = structuredClone(state);
    const current = next.topics[topic];
    const active = Object.values(next.topics).flatMap(record => (
      record.incumbent ? [fingerprint(record.incumbent.text)] : []
    ));
    const exclusions = [...knownSeeds, ...basesSet, ...current.retired, ...active];
    const restorable = current.history.map(item => candidateFor(topic, item, exclusions));
    const index = restorable.findLastIndex(Boolean);
    if (index < 0) return { restored: false, reason: REASONS.noRollback };

    if (current.incumbent) {
      current.retired = addHash(current.retired, fingerprint(current.incumbent.text), HISTORY_LIMIT);
    }
    current.incumbent = restorable[index];
    current.plateau = 0;
    current.history = current.history.slice(0, index);
    current.group = { seen: 0, passed: 0, best: null };
    next.rollbacks += 1;
    next.lastReason = 'rollback';
    if (!commit(next)) return { restored: false, reason: REASONS.write };
    for (const [id, request] of pending) {
      if (request.topic === topic) pending.delete(id);
    }
    return { restored: true, reason: REASONS.rollback };
  }

  function selected() {
    return TOPIC_NAMES.flatMap(topic => {
      const incumbent = state.topics[topic].incumbent;
      return incumbent && !isOriginal(fingerprint(incumbent.text)) ? [{ topic, ...incumbent }] : [];
    });
  }

  function summary() {
    const comparison = { chosen: { seen: 0, passed: 0 }, random: { seen: 0, passed: 0 } };
    for (const code of state.trials) {
      const arm = code.toUpperCase() === 'R' ? comparison.random : comparison.chosen;
      arm.seen++;
      if (code.toUpperCase() === code) arm.passed++;
    }
    const weights = Object.fromEntries(TOPIC_NAMES.map(topic => [
      topic, Object.fromEntries(STYLE_NAMES.map(style => {
        const arm = state.topics[topic].arms[style];
        return [style, { alpha: arm.wins + 1, beta: arm.losses + 1, mean: mean(arm) }];
      })),
    ]));
    const lastGroups = Object.fromEntries(TOPIC_NAMES.flatMap(topic => {
      const group = state.topics[topic].lastGroup;
      return group ? [[topic, { ...group }]] : [];
    }));
    return {
      attempts: state.attempts,
      accepted: state.accepted,
      rejected: state.attempts - state.accepted,
      generations: state.generations,
      promotions: state.promotions,
      refreshes: state.refreshes,
      comparison,
      rollbacks: state.rollbacks,
      retained: selected().length,
      lastReason: REASONS[writeFailed ? 'write' : state.lastReason],
      updatedAt: state.updatedAt,
      policy: 'Бета-оценки по темам; доля исследовательских запросов 0,2',
      weights, lastGroups,
    };
  }

  return { plan, observe, rollback, summary, selected };
}
