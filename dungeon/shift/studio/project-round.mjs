// Local read-only projection of P-9 bridge.py receipt.json + runbook.py audio.json.
// Pass one producer's trusted JSON and an independently computed digest and byte
// length of voice.mp3, not a copy of the audio metadata. Never export the inputs.
// One deterministic row per roundAt: refresh by replacement, never append events.
// "verified" means the receipts agree with the artifact, not playback, payment,
// quality, training, identity, or responsibility. Source trust is an upstream duty.
export function projectRound({receipt:r, audio:a, artifact:b, asOf} = {}) {
  const ts = n => Number.isSafeInteger(n) && n >= 1e12 && n < 1e13;
  const digest = h => typeof h === 'string' && /^[a-f0-9]{64}$/.test(h);
  const score = n => Number.isFinite(n) && n >= -16 && n <= 47;
  const valid = n => ts(n) && n <= asOf;
  const row = (state, reason, roundAt=null, extra={}) =>
    Object.freeze({roundAt, state, reason, ...extra});
  if (!ts(asOf) || !valid(r?.at)) return row('unknown', 'no_valid_round');
  const at = r.at;
  const blocked = reason => row('blocked', reason, at);
  if (!digest(r.hash) || !Number.isInteger(r.unique) || r.unique<1 || r.unique>16 ||
      !Number.isFinite(r.maxCos) || Math.abs(r.maxCos)>1)
    return blocked('invalid_receipt');
  if (r.ready!==true || r.indexed!==true) return row('pending','not_indexed',at);
  if (a==null || (valid(a.at) && a.at<at)) return row('pending','awaiting_voice',at);
  if (a.at!==at) return blocked('different_round');
  if (!valid(a.produced) || a.produced<at || a.unique!==r.unique ||
      a.path!=='voice/'+at+'.mp3' || a.audit!==false || a.solver!=='held-karp')
    return blocked('inconsistent_voice');
  if (!Array.isArray(a.order) || a.order.length!==16 || new Set(a.order).size!==16 ||
      !Array.from(a.order).every(i => Number.isInteger(i) && i>=0 && i<16))
    return blocked('invalid_order');
  if (![a.original,a.baseline,a.final].every(score) ||
      a.final>a.baseline+1e-5 || a.baseline>a.original+1e-5)
    return blocked('invalid_comparison');
  if (!b) return row('pending','awaiting_artifact',at);
  if (!Number.isSafeInteger(a.size) || a.size<=10000 || a.size>=4000000 ||
      !digest(a.sha256) || b.sha256!==a.sha256 || b.size!==a.size)
    return blocked('artifact_mismatch');
  return row('verified','receipts_match',at,{
    producedAt:a.produced, distinct:r.unique, repeated:16-r.unique,
    similar:r.maxCos>0.84, before:a.original, baseline:a.baseline, after:a.final
  });
}
