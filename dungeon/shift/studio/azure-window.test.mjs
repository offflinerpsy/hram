import {azureWindow} from './azure-window.mjs';
const services = 'ABCDEFGH'.split('');
const daily = {};
for (let i=0; i<60; i++) {
  const day = new Date(Date.UTC(2027,1,13-i)).toISOString().slice(0,10);
  daily[day] = Object.fromEntries(services.map(s => [s,'1.01']));
}
const sample = {scope:'subscription',currency:'USD',asOf:'2027-02-14',
  through:'2027-02-13',daily,services};
const run = (override={}) => azureWindow({...sample,...override});
let checks = 0;
function ok(v) { if (!v) throw new Error('Failed check ' + (checks+1)); checks++; }
function rejects(change) { let thrown=false; try { run(change); } catch { thrown=true; } ok(thrown); }
const baseline = JSON.stringify(sample);
ok(run().tier4.strictDays === 60 && run().from === '2026-12-16');
ok(JSON.stringify(sample) === baseline);
const seven = {services: services.slice(0,7)};
ok(run(seven).tier4.strictDays === 60);
daily['2027-02-13'].H=0;
daily['2027-02-12'].G=0;
ok(run().tier4.strictDays === 1 && run().tier3.strictDays === 60);
ok(run().same60.length === 6); // no rotating seventh service
daily['2027-02-12'].G='1.00';
ok(run().tier4.strictDays === 1 && run().tier4.inclusiveDays === 60);
ok(run().rows[6].boundary[0] === '2027-02-12');
daily['2027-02-12'].G='1.0000000000000001';
ok(run().tier4.strictDays === 60);
delete daily['2027-02-13'].G;
ok(run().missingLatest === 1 && run().tier4.strictDays === 0);
ok(run().rows[6].below.length === 0 && run().rows[6].missing.length === 1);
daily['2027-02-13'].G=-0.1;
ok(run().rows[6].latest === 'below' && run().missingLatest === 0);
daily['2027-02-13'].G=1.001;
delete daily['2026-12-16'];
ok(run().tier4.strictDays === 59 && run().rows[0].missing[0] === '2026-12-16');
ok(run({services:services.slice(0,5)}).tier4.enoughCandidates === false);
ok(run({scope:'p9',daily:{}}).missingLatest === 8);
rejects({scope:'unknown'}); rejects({currency:'EUR'});
rejects({asOf:'2027-02-13'}); rejects({through:'2027-02-29'});
rejects({services:[...services,'a']}); rejects({services:[' ']});
rejects({daily:{'2027-02-13':{A:'1x'}}});
rejects({daily:{'2027-02-13':{A:Infinity}}});
console.log(checks + ' Azure planning checks passed');
