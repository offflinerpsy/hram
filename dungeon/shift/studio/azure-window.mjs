// Read-only planning signal. Never a Microsoft eligibility decision.
// Input: one scope's daily ActualCost in USD, keyed by UTC usage date and
// verified unique ServiceName. Aggregate aliases/resources upstream; never
// combine whole-subscription spend with a P-9 subset. Missing is not zero.
// p8_azure_actual.py exports "daily"; do not feed rounded "recent" amounts.
// 'asOf' = export UTC date. 'through' = last closed UTC day selected for
// analysis, not a promise of settlement. Rerun when Azure restates costs.
const DAY = 86400000;
function utcDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new TypeError('Expected YYYY-MM-DD');
  const t = Date.parse(value + 'T00:00:00Z');
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== value)
    throw new RangeError('Invalid usage date');
  return t;
}
function entries(o) {
  return !!o && typeof o === 'object' && !Array.isArray(o);
}
function mark(amount) {
  if (amount == null) return 'missing';
  if (typeof amount === 'number' && Number.isFinite(amount))
    return amount > 1 ? 'above' : amount === 1 ? 'boundary' : 'below';
  // Compare exact decimal strings without rounding 1.0000000000000001 to 1.
  if (typeof amount !== 'string' || !/^-?(0|[1-9]\d*)(\.\d+)?$/.test(amount))
    throw new TypeError('Expected USD decimal, finite number or null');
  if (amount.startsWith('-')) return 'below';
  const [whole, fraction = ''] = amount.split('.');
  if (whole === '0') return 'below';
  return whole === '1' && !/[1-9]/.test(fraction) ? 'boundary' : 'above';
}
export function azureWindow({daily, currency, through, asOf, services, scope}) {
  if (!['subscription', 'p9'].includes(scope) || currency !== 'USD' || !entries(daily))
    throw new TypeError('Provide one scope, USD and daily ActualCost');
  if (!Array.isArray(services) || !services.length ||
      services.some(s => typeof s !== 'string' || !s || s.trim() !== s) ||
      new Set(services.map(s => s.toLowerCase())).size !== services.length)
    throw new TypeError('Provide distinct verified service names');
  const day = utcDay(through);
  if (day >= utcDay(asOf)) throw new RangeError('Exclude open UTC days');
  const dates = Array.from({length: 60}, (_, i) =>
    new Date(day - i * DAY).toISOString().slice(0, 10));
  const rows = services.map(service => {
    const marks = dates.map(date => {
      const row = Object.hasOwn(daily, date) ? daily[date] : null;
      if (row == null) return 'missing';
      if (!entries(row)) throw new TypeError('Expected daily service totals');
      return mark(Object.hasOwn(row, service) ? row[service] : null);
    });
    const streak = allowed => {
      const i = marks.findIndex(m => !allowed.includes(m));
      return i === -1 ? marks.length : i;
    };
    const datesWith = state => dates.filter((_,i) => marks[i] === state);
    return {service, latest: marks[0], strictDays: streak(['above']),
      inclusiveDays: streak(['above','boundary']), missing: datesWith('missing'),
      boundary: datesWith('boundary'), below: datesWith('below')};
  });
  // The N-th longest per-service suffix is the longest suffix with the
  // SAME N services every day, even if more than seven are configured.
  function tier(n) {
    const common = key => rows.map(r => r[key]).sort((a,b) => b-a)[n-1] ?? 0;
    return {required: n, strictDays: common('strictDays'),
      inclusiveDays: common('inclusiveDays'), enoughCandidates: rows.length >= n};
  }
  return {scope, currency, asOf, from: dates[59], through,
    planningOnly: true, aboveThrough: rows.filter(r => r.latest === 'above').length,
    missingLatest: rows.filter(r => r.latest === 'missing').length,
    same60: rows.filter(r => r.strictDays === 60).map(r => r.service),
    tier3: tier(5), tier4: tier(7), rows};
}
