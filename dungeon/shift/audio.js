/* Night watch • Original synthesis & score, MIT (repository LICENSE).
 * Mono, float32 PCM, 22050 Hz, generated lazily. No samples, files, network or voices
 * recorded from people. The watch is an open fifth; only the choir resolves it.
 *
 * trigger                 cue                  bus           priority    visible equivalent
 * opt in                  water & iron         ambience      0           room
 * opt in                  watch (open fifths)  score         0           clock
 * visible warning         double pulse         ambience      0           alarm
 * tile contact            step, keys           sfx           1           player / patrol
 * guard ordered away      escort               sfx           2           guard moves
 * accepted order          order                sfx           2           ledger entry
 * gate state changes      lock / unlock        sfx           3           portcullis
 * testimony or archive    evidence             sfx           3           new fact, not a verdict
 * lectern imprint         altar                sfx           3           imprint
 * change rule / revert    lesson / rollback    sfx           3           version
 * alarm change            alarm                sfx           4           status
 * control decision        pass / fail          sfx           5           test outcome
 * clock boundary          bell + admitted      sfx + choir   6           time, roster
 * accepted recitation     hymn, once           choir         7           three stanzas
 * handover                end                  score         4           debrief
 */
function createShiftAudio(win,onState) {
  'use strict';
  onState ??= () => {};
  const levels = {master:.8,ambience:.5,sfx:.85,score:.42,choir:.8};
  const doc = win.document, rate=22050, tau=Math.PI*2, ids=['aster','beryl','cinder'];
  const seen=new Set(), active=new Set(), bank=new Map(), listeners=[];
  const clamp=x=>Math.min(1,Math.max(0,x));
  let ctx=null, output=null, buses={}, pad=1, epoch=0, timer=0;
  let wanted=false, paused=false, away=false, dead=false, state='off';
  let ended=false, played=false, alarm='normal', stroke=0, shoe=0, keys=0;
  const sleeping=()=>paused || away || !!doc?.hidden;
  const audible=()=>!dead && wanted && !sleeping() && state==='running' && ctx?.state==='running';
  const status=()=>state, getLevels=()=>({...levels});
  function update(next) {
    if (state===next) return;
    state=next;
    try { onState(state); } catch { /* an overlay must not strand a playing node */ }
  }
  function watch(target,name,fn) {
    target?.addEventListener?.(name,fn);
    listeners.push(()=>target?.removeEventListener?.(name,fn));
  }
  function ramp(p,v,duration) {
    const now=ctx.currentTime, old=p.value;
    p.cancelScheduledValues(now);
    p.setValueAtTime(old,now);
    p.linearRampToValueAtTime(v,now+duration);
  }
  function adjust(bus,duration=.035) {
    if (buses[bus]) ramp(buses[bus].gain,levels[bus]*(bus==='master'?pad:1),duration);
  }
  function setLevel(bus,n) {
    if (!Object.hasOwn(levels,bus) || !Number.isFinite(n)) return false;
    levels[bus]=clamp(n);
    if (audible()) adjust(bus);
    return true;
  }
  // A deterministic brush, struck resonances and rounded choir formants.
  // Sounds never receive a suspect's undiscovered evidence or hidden status.
  function bake(key,seconds,paint) {
    if (bank.has(key)) return bank.get(key);
    const b=ctx.createBuffer(1,Math.ceil(seconds*rate),rate);
    const data=b.getChannelData(0), length=data.length;
    let seed=871;
    for (const letter of key) seed=(seed*33+letter.charCodeAt(0))>>>0;
    const noise=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2147483648-1);
    function ring(at,hz,duration,level,attack=.003,decay=5,vibrato=0) {
      const start=Math.round(at*rate), n=Math.min(length-start,Math.round(duration*rate));
      const inc=tau*hz/rate, rise=1/(attack*rate), fall=Math.exp(-decay/n);
      let phase=0,amp=level;
      for(let j=0; j<n; j++) {
        phase+=inc*(vibrato ? 1+.0037*Math.sin(vibrato*j/rate) : 1);
        data[start+j]+=Math.sin(phase)*amp*Math.min(1,j*rise,(n-j)/(.022*rate));
        amp*=fall;
      }
    }
    function brush(at,duration,level,tone=.6,attack=.002,decay=5) {
      const start=Math.round(at*rate), n=Math.min(length-start,Math.round(duration*rate));
      const fall=Math.exp(-decay/n), rise=1/(rate*attack);
      let smooth=0,deep=0,amp=level;
      for(let j=0; j<n; j++) {
        smooth+=tone*(noise()-smooth);
        deep+=tone*.15*(smooth-deep);
        data[start+j]+=(smooth-deep)*amp*Math.min(1,j*rise,(n-j)/(.018*rate));
        amp*=fall;
      }
    }
    function vowel(at,hz,span,voice) {
      brush(at,.23,.085,.17,.04);
      const timbre=[[.8,.95,.45,.31,.12,.19],[.85,.52,.65,.22,.1,.08],[1,.54,.24,.16,.17,.04]][voice];
      timbre.forEach((a,i)=>ring(at,hz*(i+1),span,a,.13,1.65,(4.43+voice*.49)*tau));
      ring(at+.025,hz*1.005,span-.035,.48,.16,1.75);
    }
    function wood(at,hz,k=1) {
      brush(at,.065,.45*k,.45);
      ring(at,hz,.21,.7*k);
      ring(at+.003,hz*2.71,.1,.25*k);
    }
    function prism(at,hz,span,k=1) {
      ring(at,hz,span,k,.01);
      ring(at,hz*2.008,span*.7,.4*k,.007);
      ring(at,hz*3.11,span*.43,.16*k,.006);
    }
    paint({ring,brush,vowel,wood,prism});
    // Two near-wall reflections, including in mono. No delayed nodes on pause.
    const a=Math.round(rate*.048), c=Math.round(rate*.089);
    for (let i=a; i<length; i++) data[i]+=data[i-a]*.19-(i>=c?data[i-c]*.135:0);
    let peak=.001;
    for(let i=0;i<length;i++) peak=Math.max(peak,Math.abs(data[i]));
    for(let i=0;i<length;i++) data[i]*=Math.min(1,i/30,(length-1-i)/180)/peak;
    bank.set(key,b);
    return b;
  }
  function bed(key) {
    if (key==='water') return bake(key,9.9,({brush,ring})=>{
      brush(0,9.9,.79,.018,.38,0);
      brush(.14,9.26,.071,.17,1.7,0);
      ring(.2,73.42,9.1,.035,1,0);
      for(const [at,hz] of [[.86,1124],[1.09,900],[4.71,780],[8.82,1320]]) {
        ring(at,hz,.19,.21,.004,8);
        ring(at+.008,hz*.62,.32,.095,.004,7);
        brush(at,.15,.13,.37);
      }
      ring(6.41,333,.5,.08,.07);
      ring(6.45,1346,.58,.069,.023);
    });
    if (key==='watch') return bake(key,17.8,({ring,prism})=>{
      for(const [at,hz] of [[0,146.83],[3.9,110],[8.2,130.81],[11.9,98]]) {
        ring(at,hz,5.4,.42,.55,2.8);
        ring(at+.05,hz*1.501,5.1,.24,.48,2.85);
        ring(at+.3,hz*2.004,4.4,.13,.5,3.1);
      }
      prism(.42,293.66,2.4,.28); prism(1.51,440,2.1,.15);
      prism(8.12,392,2.7,.29); prism(9.21,293.66,2.48,.19);
      prism(13.79,220,3,.18);
    });
    const fast=key==='critical';
    return bake(key,fast?1.3:2.6,({wood,ring})=>{
      wood(.04,118,.54); ring(.04,73,.7,.76);
      if (fast) {wood(.28,160,.43);ring(.28,105,.42,.28);}
    });
  }
  function foley(material,guard,i) {
    return bake((guard?'keys':'shoe')+material+i,.34,({ring,brush,wood})=>{
      const factor=[.92,1.06,1,.96][i],pitch=factor*(guard?98:137),soft=material==='carpet';
      brush(0,.17,soft?1.35:.65,soft ? .07:.58,.004);
      brush(.044,.14,soft ? .88:.26,soft ? .075:.38,.016);
      ring(.002,pitch,.15,soft ? .18:.46);
      if(material==='bridge') {
        wood(.014,pitch*1.68,.76); wood(.065,pitch*2.34,.36);
        ring(.017,pitch*.71,.24,.55);
      } else if(!soft) {
        ring(.006,pitch*3.71,.13,.31);
        brush(.023,.068,.51,.78);
      }
      if(guard) {
        ring(.045,1340*factor,.19,.27);
        ring(.068,2026*factor,.22,.23);
        brush(.065,.09,.19);
      }
    });
  }
  function strike() {
    return bake('bell',3.1,({brush,ring})=>{
      brush(0,.094,.36,.42);
      for(const [ratio,amp,span] of [[.5,.53,2.9],[1,1,3],[1.004,.34,2.4],[1.196,.68,2.5],[1.502,.36,2],[2.01,.34,1.64],[2.7,.19,1.15],[4.91,.12,.9]]) {
        ring(.002,293.66*ratio,span,amp,.006,4.4);
      }
    });
  }
  function voice(name,full) {
    const slot=ids.indexOf(name);
    return bake((full?'hymn-':'answer-')+name,full?5.35:1.55,({vowel})=>{
      const line=[[146.83,164.81,196,146.83],[220,246.94,220,220],[349.23,392,329.63,293.66]][slot];
      if(full) line.forEach((note,i)=>vowel(i*1.04+.055*slot,note,i===3?1.94:1.11,slot));
      else vowel(.02,line[0],1.48,slot);
    });
  }
  function detail(key) {
    return bake(key,key.startsWith('end-')?3.2:1.22,({brush,ring,wood,prism})=>{
      switch(key) {
        case 'evidence':
          brush(0,.29,.72,.68,.037,3.4); brush(.075,.17,.62,.28,.025);
          wood(.13,478,.56); prism(.185,1174.66,.62,.39); break;
        case 'altar':
          brush(0,.16,.43,.26); prism(.02,587.33,1,.75); prism(.145,880,1,.55); break;
        case 'order':
          brush(0,.09,.53,.31); wood(.024,169); wood(.088,274,.53); break;
        case 'lock': case 'unlock': {
          const down=key==='lock';
          brush(0,.48,.63,.15,.06,2.8);
          for(let i=0;i<5;i++) ring(.045*i,down?620-i*63:300+i*65,.17,.29);
          const at=down ? .245:.14;
          wood(at,down?119:252,1.14);
          ring(at,down?76:388,.41,.67); ring(at+.01,down?762:1165,.57,.39);
          brush(at,.23,.68,.58); ring(at+.075,1524,.28,.16); break;
        }
        case 'escort':
          for(const t of [0,.099,.23]) {
            brush(t,.091,.4,.6); ring(t+.006,1420,.29,.5); ring(t,1888,.18,.41);
          }
          break;
        case 'alarm':
          for(const t of [0,.234]) {wood(t,156); ring(t,89,.55,.78); ring(t,436,.43,.55);} break;
        case 'lesson':
          wood(0,278); wood(.087,412,.74); wood(.225,575,.61); prism(.23,493.89,.65,.39); break;
        case 'rollback':
          for(let i=0;i<5;i++) {wood(i*.07,620-i*85,.63);brush(i*.07,.06,.37);}
          ring(.28,196,.37,.72); break;
        case 'pass':
          prism(0,440,.73,.68); prism(.143,587.33,.78); prism(.304,880,.85,.62); break;
        case 'fail':
          wood(.01,173); ring(.01,235,.4,.73);
          wood(.214,119); ring(.214,146.83,.78,.94); ring(.227,155.56,.61,.49); break;
        case 'end-complete':
          prism(0,293.66,2); prism(.17,440,2); prism(.32,587.33,2.65,.83); break;
        case 'end-late':
          prism(0,293.66,2); prism(.74,440,2,.7); prism(.97,587.33,2.1,.61); break;
        case 'end-partial':
          prism(0,293.66,1.82); prism(.72,220,2.37,.64); break;
        default: wood(0,173,.71); ring(.13,146.83,2.16,.56,.04); break;
      }
    });
  }
  function eject(v,stop=true) {
    if(!active.delete(v)) return;
    v.source.onended=null;
    if(stop) {try {v.source.stop();} catch {}}
    try {v.source.disconnect();v.gain.disconnect();} catch {}
  }
  function flush() {
    for(const v of active) eject(v);
    if (buses.master) {
      const p=buses.master.gain;
      p.cancelScheduledValues(ctx.currentTime);
      p.setValueAtTime(0,ctx.currentTime);
    }
  }
  function play(buffer,bus,peak,priority,delay=0,loopKey='') {
    if(!audible()) return false;
    if(!loopKey) {
      const shots=[...active].filter(v=>!v.loopKey);
      if(shots.length>=8) {
        const victim=shots.reduce((a,b)=>a.priority<=b.priority?a:b);
        if(priority<victim.priority) return false;
        eject(victim);
      }
    }
    const source=ctx.createBufferSource(),gain=ctx.createGain();
    const v={source,gain,priority,loopKey};
    source.buffer=buffer; source.loop=!!loopKey;
    source.connect(gain); gain.connect(buses[bus]); gain.gain.value=peak;
    source.onended=()=>eject(v,false);
    active.add(v);
    try {source.start(ctx.currentTime+delay);} catch(err) {eject(v);throw err;}
    return true;
  }
  function beds() {
    if(!audible()) return;
    const target=ended?[]:[['water','ambience',.071],['watch','score',.109]];
    if(!ended&&(alarm==='warning'||alarm==='critical')) target.push([alarm,'ambience',.145]);
    for(const v of active) if(v.loopKey && !target.some(([key])=>key===v.loopKey)) eject(v);
    for(const [key,bus,gain] of target) {
      if(![...active].some(v=>v.loopKey===key)) play(bed(key),bus,gain,0,0,key);
    }
  }
  function scene(view={}) {
    alarm=view.alarm;
    ended=!!view.ended;
    try {beds();} catch {unavailable();}
  }
  function duck(duration) {
    const now=ctx.currentTime;
    for(const key of ['ambience','score']) {
      const p=buses[key].gain,value=levels[key];
      ramp(p,value*.29,.035);
      p.setValueAtTime(value*.29,now+duration);
      p.linearRampToValueAtTime(value,now+duration+.36);
    }
  }
  function step(material='stone',guard=false,distance=0) {
    if(!audible()||ended) return false;
    if(material!=='carpet' && material!=='bridge') material='stone';
    const n=(guard?keys++:shoe++)%4;
    const intensity=(guard ? .147:.214)*(material==='carpet' ? .61:1);
    const range=Number.isFinite(distance)?clamp(distance):0;
    try {return play(foley(material,guard,n),'sfx',intensity/(1+7*range*range),1);}
    catch {unavailable();return false;}
  }
  const details={
    order:[.246,2],escort:[.171,2],lock:[.34,3],unlock:[.283,3],
    evidence:[.241,3],altar:[.245,3],lesson:[.246,3],rollback:[.234,3],
    alarm:[.283,4],pass:[.262,5],fail:[.289,5]
  };
  function cue(event) {
    if(!event || dead || event.id==null || seen.has(event.id)) return false;
    seen.add(event.id); // Silent, hidden and interrupted cues are consumed, never queued.
    const {type,outcome,minute,singers}=event;
    const voices=ids.filter(id=>Array.isArray(singers)&&singers.includes(id));
    if(type==='recite') {
      if(played || voices.length!==3) return false;
      played=true;
    }
    if(type==='bell') {
      if(![45,90,135,180].includes(minute) || minute<=stroke) return false;
      stroke=minute;
    }
    if(!audible()) return false;
    try {
      if(type==='bell') {
        duck(1.75);
        play(strike(),'sfx',.365,6);
        // Aster owns the first beat. Nobody takes his place if absent.
        for(const name of voices) play(voice(name,false),'choir',.163,6,.51+ids.indexOf(name)*.29);
        return true;
      }
      if(type==='recite') {
        const parts=voices.map(name=>voice(name,true));
        duck(4.96);
        for(const part of parts) play(part,'choir',.203,7);
        return true;
      }
      if(type==='end') {
        const ending=['complete','late','partial'].includes(outcome)?outcome:'handover';
        return play(detail('end-'+ending),'score',.182,4,.15);
      }
      if(!Object.hasOwn(details,type)) return false;
      const [level,priority]=details[type];
      if(priority>=4) duck(.63);
      return play(detail(type),'sfx',level,priority);
    } catch {unavailable();return false;}
  }
  function connect() {
    const Audio=win.AudioContext||win.webkitAudioContext;
    ctx=new Audio();
    const a=ctx;
    output=a.destination;
    // Monotone soft ceiling. Without a shaper reserve enough for all voices:
    // .24 * (8*.365 + .071 + .109 + .145) < .78 sample peak.
    pad=.24;
    if(typeof a.createWaveShaper==='function') {
      const limit=a.createWaveShaper(),curve=new Float32Array(2049);
      for(let i=0;i<curve.length;i++) {
        const x=i/1024-1,y=Math.abs(x);
        curve[i]=Math.sign(x)*(y<.52?y:.52+.265*Math.tanh((y-.52)/.265));
      }
      limit.curve=curve;
      limit.connect(a.destination);
      output=limit;
      pad=1;
    }
    for(const key of Object.keys(levels)) {
      const gain=buses[key]=a.createGain();
      gain.gain.value=key==='master'?0:levels[key];
      gain.connect(key==='master'?output:buses.master);
    }
    a.onstatechange=()=>{
      if(a!==ctx || dead || !wanted || sleeping()) return;
      if(a.state==='closed') {unavailable();return;}
      if(state==='running' && a.state!=='running') {
        invalidate(); flush(); update('blocked');
      }
    };
  }
  function disconnect() {
    if(!ctx) return;
    ctx.onstatechange=null;
    for(const bus of Object.values(buses)) {try {bus.disconnect();} catch {}}
    if(output && output!==ctx.destination) {try {output.disconnect();} catch {}}
    try {ctx.close()?.catch?.(()=>{});} catch {}
    ctx=null; buses={}; output=null;
    bank.clear();
  }
  function invalidate() {
    epoch++;
    if(timer) win.clearTimeout?.(timer);
    timer=0;
  }
  function unavailable() {
    invalidate(); wanted=false;
    flush(); disconnect(); update('unavailable');
  }
  function park() {
    invalidate(); flush();
    try {ctx?.suspend?.()?.catch?.(()=>{});} catch {}
    update(wanted?'paused':'off');
  }
  async function start(gesture=false) {
    if(dead||!wanted) return false;
    if(sleeping()&&!gesture) {park();return false;}
    if(audible()) return true;
    invalidate();
    const token=epoch;
    const current=()=>token===epoch && !dead && wanted;
    update('starting');
    try {
      if(ctx?.state==='closed') disconnect();
      if(!ctx) connect();
      const a=ctx;
      timer=win.setTimeout?.(()=>{
        if(!current()) return;
        invalidate();flush();update(sleeping()?'paused':'blocked');
      },1800);
      await a.resume();
      if(!current()||ctx!==a) return false;
      invalidate();
      if(sleeping()) {park();return false;}
      if(a.state!=='running') {flush();update('blocked');return false;}
      update('running');
      try {
        for(const key of Object.keys(levels)) adjust(key,.065);
        beds();
      } catch {unavailable();return false;}
      return true;
    } catch {
      if(current()) {
        if(!ctx || !buses.master || ctx.state==='closed') unavailable();
        else {invalidate(); flush(); update(sleeping()?'paused':'blocked');}
      }
      return false;
    }
  }
  function enable() {
    if(dead) return Promise.resolve(false);
    wanted=true; return start(true);
  }
  function mute() {
    if(dead) return;
    wanted=false; park();
  }
  function focus() {
    if(!wanted||dead) return;
    if(sleeping()) park();
    else if(state!=='starting'&&!audible()) void start();
  }
  watch(doc,'visibilitychange',focus);
  watch(win,'pagehide',()=>{away=true;focus();});
  watch(win,'pageshow',()=>{away=false;focus();});
  function pause(on=true) {
    if(paused===!!on || dead) return;
    paused=!!on;
    focus();
  }
  function reset() {
    if(dead) return;
    seen.clear(); played=ended=false;
    stroke=shoe=keys=0; alarm='normal';
    flush();
    if(audible()) {
      try {
        for(const key of Object.keys(levels)) adjust(key,.065);
        beds();
      } catch {unavailable();}
    }
  }
  function destroy() {
    if(dead) return;
    mute(); dead=true;
    for(const off of listeners.splice(0)) off();
    disconnect(); seen.clear();
  }
  return {enable,mute,pause,destroy,setLevel,getLevels,scene,step,cue,reset,status};
}
