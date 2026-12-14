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

export async function discover(now, fetcher = fetch) {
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

