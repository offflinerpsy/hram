/*
 * The vault beneath Hram. Geometry belongs to the walkable map, not to the
 * decision engine. The host supplies both input and the animation clock.
 * Movement cannot spend shift time, select a case or issue an order.
 */
function createShiftWorld(canvas, hooks) {
  'use strict';
  const { state, near, interact } = hooks || {};
  const W = 480, H = 288, T = 16, cols = 30, rows = 18;
  canvas.width = W;
  canvas.height = H;
  const screen = canvas.getContext('2d');
  screen.imageSmoothingEnabled = false;
  let ctx = screen, plate = null;

  // Masonry, furniture, pillars and water all block the same BFS as keys.
  const floor = [
    '##############################',
    '##############################',
    '#ss...sss|ss..s..ss|sssssssss#',
    '#s.......|.........|.........#',
    '#....ss......................#',
    '#.......o|.........|o.......s#',
    '###..#######o....o######..####',
    '#ss..sss|............|ss..sss#',
    '#s.........~~........|.....ss#',
    '#s.........~~................#',
    '#s......|............|......s#',
    '####..######o....o#####...####',
    '#sss..sss|.........|sss...sss#',
    '#s.......|.........|~~~...~~~#',
    '#............................#',
    '#s.......|.........|~~~...~~~#',
    '#sss...ss|....s....|~~~~~~~~~#',
    '##############################'
  ];
  const posts = {
    chief: [4, 3], altar: [14, 3], cell: [24, 4], archive: [4, 9],
    guard: [16, 9], quarantine: [25, 9], trainer: [4, 14], exit: [14, 15]
  };
  const chambers = {
    chief: ['Начальник смены', 'Office'], altar: ['Придел Храма', 'Chapel'],
    cell: ['Камеры', 'Cells'], archive: ['Архив', 'Archive'],
    guard: ['Галерея', 'Gallery'], quarantine: ['Карцер', 'Isolation'],
    trainer: ['Мастерская', 'Workshop'], exit: ['Лестница', 'Stairs'],
    bridge: ['Водосброс', 'Aqueduct']
  };
  const names = Object.keys(posts);
  const tile = (x, y) => y * cols + x, tx = p => p % cols, ty = p => Math.floor(p / cols);
  const cx = p => tx(p) * T + 8, cy = p => ty(p) * T + 8;
  const manhattan = (a, b) => Math.abs(tx(a) - tx(b)) + Math.abs(ty(a) - ty(b));
  const postAt = new Map(names.map(id => [tile(...posts[id]), id]));
  let shutter = false;
  const gate = (x,y) => (x===24 || x===25) && y===6;
  const pass = (x, y, sealed = shutter) => Number.isInteger(x) && Number.isInteger(y) &&
    x > 0 && y > 0 && x < cols - 1 && y < rows - 1 &&
    floor[y][x] === '.' && !(sealed && gate(x,y)) && !postAt.has(tile(x, y));
  const idOf = id => typeof id === 'string' && names.includes(id) ? id : null;
  function zone(x, y) {
    if (y < 6) return x < 9 ? 'chief' : x > 19 ? 'cell' : 'altar';
    if (y > 11) return x < 9 ? 'trainer' : x > 19 ? 'bridge' : 'exit';
    return x < 8 ? 'archive' : x > 21 ? 'quarantine' : 'guard';
  }
  const dirs = [1, -cols, -1, cols];
  // Return the shortest route, excluding the origin. Never walk through an
  // interaction hotspot: approach it from a reachable cardinal neighbour.
  function route(start, to, range = 0) {
    const parents = new Int16Array(rows * cols).fill(-1);
    parents[start] = start;
    const queue = [start];
    for (const p of queue) {
      if (manhattan(p, to) <= range) {
        const result = [];
        for (let n = p; n !== start; n = parents[n]) result.push(n);
        return result.reverse();
      }
      for (const d of dirs) {
        const n = p + d;
        if (parents[n] === -1 && pass(tx(n), ty(n))) {
          parents[n] = p;
          queue.push(n);
        }
      }
    }
    return null;
  }

  // The static bell of every desk remains callable during an escort. Clicking
  // an actual patrolling officer instead intercepts them in the corridor.
  const home = tile(15, 9);
  let player = home, previous = home, stamp = -1000, now = 0, last = null;
  let facing = 1, east = 1, move = [], nextAt = 0, intent = null, contact = null;
  let active = null, room = '', scene = {}, crew = new Map(), badges = [];
  const stride = 115;
  const calm = () => !!scene.reduced;
  function sync(prefer = null) {
    const title = chambers[zone(tx(player), ty(player))][scene.locale === 'en' ? 1 : 0];
    const beside = names.filter(id => manhattan(tile(...posts[id]), player) === 1);
    if (contact?.actor && !scene.paused) {
      const officer = crew.get(contact.actor);
      if (!officer || officer.p !== contact.p || officer.station !== contact.station) contact = null;
    }
    if (contact && manhattan(contact.p, player) === 1) beside.push(contact.id);
    // Walking up by keyboard also permits talking to an officer in motion.
    for (const [id,a] of crew) {
      if (a.slot < 0 && manhattan(a.p,player) === 1) beside.push(id);
    }
    const newId = beside.includes(prefer) ? prefer : beside[0] || null;
    if (newId !== active || room !== title) {
      active = newId;
      room = title;
      near?.(active, room);
    }
  }
  function stop() {
    move = [];
    intent = null;
    nextAt = 0;
  }
  function leave() {
    contact = null;
    sync();
  }
  function walk(p) {
    if (!pass(tx(p), ty(p)) || manhattan(player, p) !== 1) return false;
    previous = player;
    facing = p - player;
    if (Math.abs(facing) === 1) east = facing;
    player = p;
    stamp = now;
    contact = null;
    sync();
    return true;
  }
  function step(dx, dy) {
    if (!Number.isInteger(dx) || !Number.isInteger(dy) || Math.abs(dx) + Math.abs(dy) !== 1) return false;
    stop();
    return walk(player + dx + cols * dy);
  }
  function use() {
    stop();
    sync(active);
    if (!active) return false;
    const officer = crew.get(active);
    if (officer && manhattan(officer.p,player)===1) {
      contact = {p:officer.p, id:active, actor:active, station:officer.station};
    }
    interact?.(active);
    return true;
  }
  function arrive() {
    const target = intent;
    stop();
    if (!target || manhattan(player, target.p) !== 1) return;
    contact = target;
    sync(target.id);
    if (active === target.id) interact?.(active);
  }
  function travel(p, id = null, actor = null) {
    const plan = route(player, p, id ? 1 : 0);
    if (!plan) return false;
    stop();
    move = plan;
    intent = id ? {p,id,actor,station:crew.get(actor)?.station} : null;
    nextAt = now;
    if (!move.length) arrive();
    return true;
  }
  function walkTo(id) {
    return !!idOf(id) && travel(tile(...posts[id]), id);
  }
  function tap(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return false;
    const x = (clientX - r.left) * W / r.width, y = (clientY - r.top) * H / r.height;
    if (!(x >= 0 && y >= 0 && x < W && y < H)) return false;
    const p = tile(Math.floor(x / T), Math.floor(y / T));
    if (postAt.has(p)) return walkTo(postAt.get(p));
    if (p === player && Math.abs(cy(player) - y) <= 5) return use();
    // The active notch at the top of each object is also a touch target.
    let pick = null, best = 19 * 19;
    for (const badge of badges) {
      const d = (x - badge.x) ** 2 + (y - badge.y) ** 2;
      if (d < best) { best = d; pick = badge; }
    }
    if (pick) {
      if (pick.actor && pick.p !== player) return travel(pick.p, pick.id, pick.actor);
      return walkTo(pick.id);
    }
    if (!pass(tx(p), ty(p))) return false;
    return p === player ? use() : travel(p);
  }
  function restore(pos) {
    const snapshot = state?.() || {};
    const closed = snapshot.doors?.quarantine === false;
    if (!pos || !pass(pos.x, pos.y, closed)) return false;
    shutter = closed;
    stop();
    previous = player = tile(pos.x, pos.y);
    stamp = -1000;
    contact = null;
    scene = snapshot;
    wipeEchoes();
    sync();
    return true;
  }
  function reset() {
    crew.clear();
    badges = [];
    facing = east = 1;
    room = '';
    restore({x: tx(home), y: ty(home)});
  }
  function position() {
    const person = crew.get(active);
    return {x:tx(player), y:ty(player), id:active, near:active, room,
      moving:!!move.length || !!intent,
      viaBell:staff.includes(active) && (!person || manhattan(person.p,player)>1)};
  }
  const stations = () => Object.fromEntries(names.map(id => [id, {x: posts[id][0], y: posts[id][1]}]));
  // The plan and the playfield read one graph. The atlas is a detached
  // snapshot; inspecting a route cannot issue an order or redirect a walk.
  const mapSnapshot = () => ({tiles: floor.slice(), shutter});
  const pathTo = id => idOf(id) ?
    (route(player, tile(...posts[id]), 1) || []).map(n => [tx(n),ty(n)]) : [];
  const actors = () => Object.fromEntries(Array.from(crew, ([id, a]) =>
    [id, {x: tx(a.p), y: ty(a.p), station: a.station, moving: !!a.path.length, stage: a.stage}]));

  const staff = ['guard', 'chief', 'trainer'];
  const assignments = {
    guard: { guard:[18,9], cell:[26,5], archive:[6,9], quarantine:[23,9], altar:[17,5] },
    chief: { chief:[3,4], cell:[22,5], archive:[3,10], altar:[15,5], quarantine:[24,8] },
    trainer: { trainer:[6,14], altar:[11,5] }
  };
  const bunks = {
    cell: [[21,3],[24,3],[27,3]],
    trainer: [[2,14],[7,14],[5,15]],
    quarantine: [[26,9],[26,9],[26,9]],
    altar: [[12,4],[14,4],[16,4]]
  };
  const rounds = [[18,9],[19,9],[19,7],[16,7],[16,8],[18,8],[18,9],[18,10],[20,10],[20,9]];
  function dispatch(key, station, spot, slot = -1, stage = '') {
    const end = tile(...spot);
    let a = crew.get(key);
    if (!a) {
      a = {p:end, from:end, end, path:[], station, slot, stage, leg:0, dir:-1,
        time:-1000, due:now + 1600, speed:slot < 0 ? 190 : 215, effect:-5000};
      crew.set(key, a);
    }
    if (a.stage !== stage || a.station !== station) a.effect = now;
    if (a.end !== end || a.station !== station) {
      a.path = route(a.p, end) || [];
      a.end = end;
      a.station = station;
      a.leg = 0;
      a.due = now + (slot < 0 ? 0 : 250);
    }
    a.stage = stage;
    if (calm()) {
      a.from = a.p = a.end;
      a.path = [];
      a.leg = 0;
      a.effect = -5000;
      return;
    }
    if (scene.paused) return;
    if (intent?.actor === key || (contact?.actor === key && active === contact.id &&
        contact.station === station && a.p === contact.p)) {
      a.due = now + 420;
      return;
    }
    if (now < a.due) return;
    if (!a.path.length && key === 'guard' && station === 'guard') {
      a.leg = (a.leg + 1) % rounds.length;
      a.path = route(a.p, tile(...rounds[a.leg])) || [];
    }
    if (!a.path.length) return;
    a.from = a.p;
    a.p = a.path.shift();
    if (ty(a.p) === ty(a.from)) a.dir = Math.sign(a.p - a.from);
    a.time = now;
    a.due = now + a.speed + (a.path.length ? 0 : 650);
  }
  function cast() {
    const keys = new Set(staff);
    for (const id of staff) {
      const dest = scene.npcs?.[id], places = assignments[id];
      const s = idOf(dest) && Object.hasOwn(places, dest) ? dest : id;
      dispatch(id, s, places[s]);
    }
    for (const [i, entry] of (scene.cases || []).slice(0, 3).entries()) {
      if (!entry || !entry.id || keys.has(entry.id)) continue;
      keys.add(entry.id);
      const s = Object.hasOwn(bunks, entry.station) ? entry.station : 'cell';
      dispatch(entry.id, s, bunks[s][i], i, entry.stage);
    }
    for (const key of crew.keys()) if (!keys.has(key)) crew.delete(key);
  }
  // Mix whole-pixel positions only. Path/collision decisions always use tiles.
  function tween(from, to, at, speed) {
    const f = calm() ? 1 : Math.min(1, Math.max(0, (now - at) / speed));
    return [Math.round(cx(from) + (cx(to) - cx(from)) * f),
      Math.round(cy(from) + (cy(to) - cy(from)) * f),
      f < 1 ? Math.round(Math.sin(f * Math.PI) * 2) : 0];
  }

  const ink = '#10111f', dark = '#090b17', brass = '#e5ae62', ivory = '#fff1ce';
  const aqua = '#72e5d2', red = '#f96255', flame = '#ff8e46', night = '#27263d';
  const box = (x,y,w,h,color) => {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  };
  function oval(x, y, w, h, col) {
    for (let j = -h; j <= h; j++) {
      const a = Math.round(w * Math.sqrt(1 - j*j / (h*h+1)));
      box(x-a, y+j, a*2+1, 1, col);
    }
  }
  function gem(x,y,s,col,inside) {
    for (let j = -s; j <= s; j++) {
      const n = s - Math.abs(j);
      box(x-n,y+j,n*2+1,1,col);
      if (inside && n > 1) box(x-n+2,y+j,n*2-3,1,inside);
    }
  }
  function aura(x,y,r,col) {
    for (const [k,alpha] of [[1,'0a'],[.73,'12'],[.46,'19'],[.24,'26']]) {
      const size = Math.round(r*k);
      for (let j = -size; j < size; j += 3) {
        const n = Math.floor(Math.sqrt(size*size - j*j));
        if (n) box(x-n, y+j, 2*n, 3, col+alpha);
      }
    }
  }
  function sketch(x, y, art, tones, flip = false) {
    for (let row = 0; row < art.length; row++) {
      const str = art[row];
      for (let i = 0, end; i < str.length; i = end) {
        for (end = i+1; end < str.length && str[end] === str[i]; end++);
        const tone = tones[str[i]];
        if (tone) box(x+(flip ? str.length-end : i), y+row, end-i, 1, tone);
      }
    }
  }
  function column(a,b) {
    oval(a,b+5,10,4,'#090b1788');
    box(a-8,b-19,16,25,ink);
    box(a-6,b-17,12,20,'#373950');
    box(a-5,b-16,3,19,'#60617b');
    box(a-1,b-17,1,18,'#87849b');
    box(a+3,b-17,2,18,'#242234');
    for (const h of [-20,-15,1,4]) {
      box(a-9,b+h,18,4,ink);
      box(a-8,b+h,16,2,'#625e77');
      box(a-8,b+h,9,1,'#9792a3');
      box(a+3,b+h,5,2,'#4b465f');
    }
    box(a-7,b-11,14,2,'#a56c4b');
    box(a-6,b-11,5,1,brass);
    gem(a,b-10,2,brass,ink);
  }
  // Broad faces read at phone size. Narrow bevels at the light-facing edge,
  // staggered chips and soot on the underside keep the blocks from floating.
  function masonry(x,y,k,front) {
    const row = y/T, column = x/T;
    const perimeter = !column || column === cols-1;
    const shade = ['#474965','#433f5c','#48495f','#534b65','#43435a'];
    box(x,y,T,T,'#151526');
    for (let i = 0; i < 2; i++) {
      const b=y+i*7, chip=(k*5+i*7)%11;
      box(x+1,b,14,6,shade[(k+i*3)%5]);
      box(x,b+1,1,4,'#68657e');
      box(x+1,b,13,1,i?'#5b5974':'#8c8795');
      box(x+1,b+5,14,1,'#28283e');
      box(x+13,b+2,2,3,'#302f49');
      box(x+chip+1,b,2,2,'#383a54');
      if(k%3) box(x+chip+2,b+2,2,1,'#75728f66');
    }
    if (front) {
      box(x,y+10,16,6,'#0a0c1f62');
      box(x,y+12,16,1,'#636683');
      box(x,y+13,16,3,'#1e1e35');
    }
    if(perimeter || !row) box(x,y,16,16,'#070d237b');
    if(perimeter && row>1) {
      const e=x+(column?0:13);
      box(e,y,3,16,'#0f1528');
      box(e+(column?0:2),y+1,1,14,column?'#6c7288':'#373b57');
    }
  }
  function paving(x,y,k,z) {
    const colors = {archive:'#463643',chief:'#4d3741',quarantine:'#382837',
      altar:'#4b4355',trainer:'#243d47',bridge:'#203247',cell:'#26334a',exit:'#39334a'};
    box(x,y,T,T,colors[z] || '#39384d');
    if (k%3) box(x,y,16,16,k%2?'#b8c8ef09':'#100c2012');
    box(x,y+15,16,1,'#1114239c');
    box(x+15,y,1,15,'#13152785');
    box(x+1,y,12,1,'#f5ebe415');
    box(x,y+1,1,11,'#bfcdf311');
    const a=x+3+k%7,b=y+4+k%6;
    box(a,b,1+k%4,1,'#10132055');
    if(k%4===1) {
      box(a,b+1,2,1,'#c7c3d43a');
      box(a-2,b-3,1,1,'#15162992');
    }
    if(k%7===2) {
      box(x+8,y,1,4,'#12122177');
      box(x+6,y+4,3,1,'#12122177');
      box(x+5,y+5,1,2,'#12122177');
    }
  }
  function drape(a,b,w,h,tint) {
    box(a-2,b-2,w+4,3,ink);
    box(a-1,b-1,w+2,1,brass);
    for (let n=0; n<w; n++) {
      const d = n < 2 || n > w-3 ? '#ac704e' : n%4===1 ? '#26182d' : tint;
      box(a+n,b,1,h-Math.floor(Math.abs(n-w/2)*.67),d);
    }
    gem(a+w/2,b+h*.44,4,brass,tint);
    box(a+w/2,b+3,1,h-7,brass);
  }
  // Cracked marble arch, backlit window and inset fluted pillars.
  function arch(a,b,w,tint) {
    const left = a-w, top = b-w, right = a+w;
    for (let i=0; i<w; i++) {
      const r = Math.floor(Math.sqrt(w*w - i*i));
      box(a-r,b-i,2*r,1,ink);
      box(a-r+1,b-i,3,1,'#837b87');
      box(a+r-4,b-i,3,1,'#4a425a');
      if (r>5) box(a-r+5,b-i,r*2-10,1,tint);
    }
    box(left,b,2*w,13,ink);
    box(left+5,b,w*2-10,11,tint);
    for (const x of [left,right-5]) {
      box(x,b-1,5,15,'#54536c');
      box(x,b-1,2,15,'#888299');
      box(x-1,b-1,7,3,'#9393a5');
      box(x-1,b+11,7,3,'#655e75');
    }
    box(a-3,top,6,6,'#b69578');
    box(a-2,top,4,2,'#dec39b');
  }
  function books(a,b,w) {
    const binds = ['#899c85','#8f5357','#995143','#598491','#cc9463','#805568','#42616f'];
    box(a-2,b-2,w+4,27,dark);
    for(let j=0;j<2;j++) {
      const y = b+j*11;
      box(a,y,w,10,'#291e31');
      for (let i=1;i<w-3;i+=4) {
        const h=5+(i*7+j)%5;
        box(a+i,y+9-h,3,h,binds[(i+j*17)%7]);
        box(a+i,y+10-h,2,1,'#fff1ce88');
        if (i%3===1) box(a+i,y+7,3,1,'#442939');
      }
      box(a,y+9,w,3,'#734347');
      box(a,y+9,w,1,'#bf8260');
    }
    box(a,b-2,w,2,'#bd8158');
    for (let i=0;i<w;i+=20) box(a+i,b,2,22,'#603e3d');
  }
  function desk(x,y,w) {
    box(x-2,y-2,w+4,16,ink);
    box(x,y,w,11,'#784237');
    box(x,y,w,6,'#b16c46');
    box(x,y,w,1,'#e9a36a');
    box(x+3,y+3,w-5,1,'#8b543b');
    box(x+2,y+8,w-4,1,'#d88b51');
    for(let a of [x+1,x+w-4]) box(a,y+9,3,6,'#54323a');
  }
  function scroll(a,b) {
    box(a-5,b-6,12,12,'#543339');
    box(a-4,b-5,9,10,'#dcc292');
    for (const i of [-5,4]) box(a-6,b+i,13,2,'#ffdfaa');
    for (let i=0;i<3;i++) box(a-2,b-2+i*2,5-i,1,'#936448');
    box(a+2,b+2,3,3,'#a53945');
  }
  function ivy(a,b,h) {
    for(let i=0;i<4;i++) {
      const y=h-(i*13+a)%Math.ceil(h*.8);
      box(a+i*3,b,1,y,'#245057');
      for(let n=0;n<y;n+=5) {
        box(a+i*3-(n%2 ? 2 : 0),b+n,3,2,n>8 ? '#35645d' : '#457b6d');
      }
    }
  }
  function chain(x,y,len) {
    for(let j=0;j<len;j+=4) {
      box(x-1,y+j,3,4,'#141327');
      box(x-1,y+j,2,1,'#686581');
      box(x+1,y+j+1,1,2,'#5c566e');
      box(x,y+j+2,1,3,'#918692');
    }
  }

  // Permanent architectural lighting and carved details live on the cached
  // plate. These are whole-pixel bands, not a full-frame filter or a shader.
  const torches = [[41,95],[120,92],[321,98],[113,179],[322,176],[446,178],[204,252],[259,252]];
  function shade(x,y,w,h,side=1) {
    for (let j=0;j<h;j+=2) {
      const d=Math.floor(j*.55)*side;
      box(x+d,y+j,w,2,j<h*.3?'#04071883':j<h*.75?'#04071858':'#060a1b37');
    }
  }
  function pool(x,y,rx,ry,color,strength) {
    // Layer translucent ellipses, preserving the tile and carving underneath.
    for(let i=0;i<6;i++) {
      const k=1-i*.155;
      oval(x,y,Math.round(rx*k),Math.round(ry*k),color+strength);
    }
  }
  function vault() {
    // An instrument inset in the carpet marks the crossing and the four
    // watches. No hand advances until the turn engine has spent minutes.
    for(const [r,col] of [[27,'#16192e'],[26,'#796050'],[25,'#352638'],
      [24,'#623845'],[21,'#282337'],[19,'#b07853'],[18,'#3e293a']]) {
      oval(235,146,r,Math.round(r*.82),col);
    }
    for(let i=0;i<32;i++) {
      const a=i*Math.PI/16,x=235+Math.cos(a)*22,y=146+Math.sin(a)*18;
      box(x-1,y-1,i%4?1:3,i%4?1:2,i%4?'#9a6752':'#e4a762');
    }
    for(let i=-1;i<=1;i+=2) for(let j=-1;j<=1;j+=2) {
      for(let n=1;n<13;n++) {
        const w=5-Math.floor(n/3);
        box(235+i*n-w,146+j*Math.round(n*.78),w*2,1,'#76474b');
      }
    }
    for(let n=-6;n<=6;n++) {
      const d=6-Math.abs(n);
      box(235-d*3,146+n,d*6+1,1,n<0?'#c58251':'#894f43');
      box(235+n,146-d*3,1,d*6+1,n<0?'#e0a263':'#904b42');
    }
    gem(235,146,8,'#3e293a');gem(235,146,6,'#ca844f','#562d42');
    gem(235,146,2,'#e4ad66');
  }
  function ribs() {
    // Broken transverse arches. The open middle is always a clear passage.
    for(const y of [104,184]) for(const d of [-1,1]) {
      const x=d<0?200:280;
      shade(x-8,y+8,16,14,d);
      for(let i=0;i<18;i++) {
        const a=x+d*i, b=y-24+Math.floor(i*i/29);
        box(a,b,1,10,'#111326');
        box(a,b+1,1,5,'#50516b');
        box(a,b+1,1,1,'#9691a5');
        box(a,b+6,1,1,'#262840');
        if(i%6===0) box(a,b+2,1,5,'#24243a');
        box(a,b+8,1,1,'#ad7856');
      }
      for(const u of [x+24*d,x+54*d]) {
        box(u-3,y-9,7,14,'#151629');
        box(u-2,y-8,4,10,'#464865');
        box(u-2,y-8,1,10,'#888496');
        box(u-4,y-9,9,2,'#67647c');
        box(u-4,y,9,1,'#79798a');
        gem(u,y+3,2,'#55536a');
      }
    }
  }
  function ribShadow() {
    for(const y of [112,192]) {
      for(let i=1;i<cols-1;i++) if(floor[y/T-1][i]==='#') {
        const n=(i*11+y)%5;
        box(i*T,y,16,8+n,'#05081c34');
        box(i*T,y,16,4,'#06081955');
        if(floor[y/T-1][i-1]!== '#') shade(i*T-1,y,7,13,-1);
      }
    }
    for(const x of [144,304]) for(const y of [32,192]) {
      for(const h of [0,48]) {
        box(x+16,y+h,6,32,'#07091e47');
        box(x-3,y+h,3,32,'#07091e38');
      }
    }
  }
  function barsOfLight(x,y,w,h,d,col) {
    for(let i=0;i<h;i++) {
      const dx=Math.floor(i*d), width=w+Math.floor(i*.25);
      const opacity=i<h*.42?'20':i<h*.7?'17':i<h*.88?'11':'0a';
      for(let j=-1;j<=1;j++) {
        const offset=j*Math.floor(width*.37);
        box(x+offset+dx-Math.floor(width*.12),y+i,Math.round(width*.25),1,col+opacity);
      }
    }
  }
  function nightLights() {
    // Narrow windows cast cool shafts through the bars; pools on the floor
    // agree with the actual sconce positions, not a generic screen vignette.
    for(const x of [344,392,440]) barsOfLight(x,18,23,71,-.35,'#72ceff');
    for(const x of [72,182,282]) barsOfLight(x,16,15,72,-.27,'#8cffff');
    for(const x of [342,440]) pool(x,224,32,36,'#15acd2','0d');
    pool(232,32,66,68,'#ff9327','12');
    pool(192,144,28,21,'#15b3cd','0f');
    pool(71,148,37,29,'#ff9955','10');
    pool(416,141,41,27,'#ed2947','0b');
    pool(23,218,48,38,'#23ddd0','0c');
    for(const [x,y] of torches) {
      pool(x,y-4,46,39,'#ff7119','10');
      oval(x,y+11,22,7,'#ff9d2b14');
    }
    // Foreground arcade falls to indigo. A soft separation between the
    // playable stone and the outside of the map avoids a bright picture frame.
    for(let i=0;i<6;i++) {
      const w=6+i*5;
      box(0,0,w,H,'#0409211e');box(W-w,0,w,H,'#0409211e');
      box(0,0,W,2+i*3,'#07082512');box(0,H-w,W,w,'#04071a22');
    }
    for(const [x,y] of [[20,50],[115,50],[87,77],[25,122],[94,122],[64,162],
      [353,63],[401,63],[449,63],[409,160],[22,208],[103,208]]) shade(x-2,y,27,9);
  }
  function terrain() {
    box(0,0,W,H,dark);
    for(let j=0;j<rows;j++) for(let i=0;i<cols;i++) {
      const x=i*T,y=j*T,k=(i*71+j*149+i*j*3)%97,block=floor[j][i];
      const z=zone(i,j);
      if(block==='#' || block==='|') {
        masonry(x,y,k,floor[j+1]?.[i] !== '#');
        if(block==='|') {
          box(x,y,2,T,'#7e7e91'); box(x+13,y,3,T,'#16172a');
        }
        continue;
      }
      paving(x,y,k,z);
      if(block==='~') {
        box(x,y,16,16,'#102335');
        for(let l=1;l<16;l+=3) box(x+(k+l*4)%11,y+l,5,1,l%2?'#1c4256':'#194055');
      }
      if(floor[j-1]?.[i]==='#') {
        box(x,y,16,9,'#07081c44');
        box(x,y,16,3,'#07081655');
      }
      if(floor[j][i-1]==='|') box(x,y,6,16,'#08071666');
    }
    // An incomplete processional aisle. A rupture in the floor exposes a
    // siphon below; chips, inlays and traces lead toward the sanctuary.
    for(let j=53;j<259;j+=16) {
      const width=j<92?21:16;
      box(232-width,j,width*2,16,'#612d45');
      box(232-width+3,j,width*2-6,15,'#813a50');
      for(let side of [-1,1]) {
        const a=232+side*(width-2);
        box(a,j,1,16,'#d68c51');
        box(a-side*2,j,1,15,'#b2574c');
        gem(a,j+8,2,'#fad68b','#643046');
      }
      gem(232,j+8,7,'#a14250','#74334c');
      gem(232,j+8,3,'#b56051');
    }
    ribShadow();
    vault();
    // Woven red runners in command, a cooler chevron on the work floor.
    for (const [x,y,w,h,tint,thread] of [
      [33,49,42,39,'#5b2b41','#a97455'],[33,212,94,34,'#1a3541','#478488']]) {
      box(x,y,w,h,'#111322');box(x+1,y+1,w-2,h-2,tint);
      for(const b of [y+2,y+h-4]) {
        box(x+2,b,w-4,1,thread);
        for(let i=4;i<w-5;i+=6) box(x+i,b+1,2,1,thread);
      }
      for(const a of [x+3,x+w-4]) box(a,y+3,1,h-7,thread);
      for(let i=x+11;i<x+w-5;i+=14) {
        gem(i,y+(h>>1),6,thread,tint);
        gem(i,y+(h>>1),2,thread);
      }
    }
    for(let j of [96,176]) {
      for(let x=0;x<cols;x++) if(floor[j/T][x]==='#') {
        box(x*T,j+12,16,4,'#151427');
        box(x*T,j+13,16,1,'#45405a');
      }
    }
    for(let i of [9,19]) for(let j of [4,14]) {
      const x=i*16,y=j*16;
      box(x,y,T,2,'#181627'); box(x,y+14,T,2,'#826851');
      for(let n=1;n<16;n+=4) box(x+n,y+2,2,12,'#765045');
      box(x+2,y+6,12,1,'#bf8154');
    }
    // A shadowline under each interior arcade ties the isolated posts
    // to the wall and keeps the lintels separate from walkable tile.
    for(const y of [96,176]) {
      for(let i=1;i<cols-1;i++) if(floor[y/T][i]==='#') {
        box(i*T,y-3,16,5,'#151628');box(i*T,y-2,16,1,'#898397');
        box(i*T,y-1,15,2,'#52506b');
      }
    }
    // Clerestory, tracery and shafts of light.
    for(const x of [72,182,282]) {
      arch(x,17,14,'#234058');
      box(x-7,12,14,15,'#397080');
      for(let i=-6;i<8;i+=5) {
        box(x+i,9,2,17,'#95b9ac');
        box(x+i+2,9,1,17,'#123042');
      }
      box(x-9,20,18,2,'#24293a');
      gem(x,14,4,x===72?ivory:brass,'#444364');
    }
    for(let j=0;j<58;j++) {
      const gap=Math.floor(j/6);
      box(223-gap,20+j,19+gap*2,1,'#ffba4715');
      box(68-gap,19+j,5+gap,1,'#a6dfdf0e');
      box(265+gap,22+j,7+gap,1,'#9ef7e913');
    }
    arch(232,22,22,'#442332');
    oval(232,21,17,17,ink); oval(232,21,15,15,'#a2533d');
    for(let j=-14;j<=14;j++) for(let i=-14;i<=14;i++) {
      const d=i*i+j*j;
      if (d>195) continue;
      const a=Math.abs(i),b=Math.abs(j);
      const col=a===b || !a || !b ? '#542938' :
        d>149 ? '#feb752' : a+b<10 ? '#ffd782' : a>b ? '#ad494a' : '#f28143';
      box(232+i,21+j,1,1,col);
    }
    gem(232,21,6,'#823946'); gem(232,21,4,'#ffe699');
    box(231,9,3,24,ivory);box(226,17,13,2,ivory);
    for(let i=0;i<3;i++) {
      box(209+i*5,55-i*4,47-i*10,6,ink);
      box(210+i*5,55-i*4,45-i*10,2,i%2?'#c5794d':brass);
    }
    box(224,39,17,9,'#76283c');box(224,39,17,1,brass);
    gem(232,43,3,brass,'#9c4151');
    for(let a of [174,277]) {
      box(a,37,13,8,'#594354'); box(a-1,36,15,2,brass);
    }
    for(let a of [149,305]) drape(a-6,4,16,36,'#8a364b');
    // The command post: piled ledgers, wax seal, chairs, unfurled orders.
    books(17,22,31);books(97,21,44);
    drape(49,8,10,24,'#913546');drape(82,8,10,24,'#913546');
    desk(79,64,33);
    scroll(89,65);box(99,60,6,7,'#273550');box(99,60,6,2,brass);
    for(let n=0;n<7;n++) box(103+n,60-n,2,2,'#ddd5ac');
    box(16,47,14,16,ink); box(18,49,10,11,'#802e43');box(19,52,8,2,brass);
    // All three cells have their own arch, grille, feed-through and light.
    for(let i=0;i<3;i++) {
      const a=344+48*i;
      arch(a,23,21,'#171b2b');
      for(let j=-12;j<=12;j+=6) {
        box(a+j,13,2,27,'#4d6078');
        box(a+j,14,1,26,'#8491a4');
      }
      box(a-16,31,32,3,'#213142');
      box(a-18,36,36,9,'#0b1223');box(a-17,37,34,2,'#63708c');
      for(let t=0;t<=i;t++) box(a-i*3+t*6-1,40,2,4,'#cedcd7');
      box(a-15,46,31,17,'#151e31');
      box(a-14,47,29,15,'#273348');
    }
    // Record stacks. The glow behind the open manuscript is the first lead.
    books(18,95,39); books(84,95,42);
    for(const x of [21,116]) chain(x,86,14);
    // Spine supports, rail and sorted folios along the stacks.
    box(18,121,39,4,ink);box(84,121,42,4,ink);
    for(const x of [18,48,84,117]) {
      box(x,105,7,20,'#452539');box(x,105,2,19,'#996342');
      box(x-1,108,8,2,'#bc8250');box(x-1,122,9,2,'#925d44');
    }
    for(const x of [30,110]) {
      box(x-6,85,13,9,'#2b2031');box(x-5,86,11,7,'#874c45');
      box(x-5,86,11,1,'#dd9f6c');box(x,85,2,9,'#cca360');
    }
    desk(57,149,31);scroll(65,148);scroll(78,147);
    for(let j=0; j<5;j++) {
      box(17+j%2*2,126+j*8,11,6,j%2?'#87634f':'#503448');
      box(18+j%2*2,127+j*8,8,3,'#d2ab79');
    }
    // Ash pit with a fractured rim; a cursor cannot cut through the well.
    oval(192,145,19,16,ink);oval(192,143,18,15,'#56516a');
    oval(192,142,15,12,'#8a7885');oval(192,143,13,11,'#101020');
    oval(192,146,11,7,'#163c4d');
    for(let i=0;i<10;i++) {
      const a=i*Math.PI/5;
      box(191+Math.cos(a)*16,141+Math.sin(a)*13,3,4,'#2a263e');
    }
    box(176,124,4,13,'#65576d'); box(204,124,4,13,'#53455c');
    box(174,122,36,3,'#925e49'); box(174,122,18,1,brass);
    chain(194,125,15);
    // East containment vault. Its central iris, lock and bars are live.
    arch(418,127,19,'#20142a');
    box(394,128,47,33,ink);box(397,130,41,29,'#4c2839');
    for (const a of [399,435]) {
      box(a,117,4,43,'#312034');box(a,117,1,42,'#925361');
    }
    for(let i=0;i<2;i++) {
      const a=440+12*i;
      box(a,119,8,25,ink);box(a+1,120,6,22,'#755367');
      box(a+2,122,2,16,'#b07d80');box(a-1,130,10,3,'#2b1f33');
    }
    for(let x of [358,456]) chain(x,94,40);
    // The vault has a dark ceiling and a double-stepped sill. The main
    // chamber must remain readable as a destination when the gate closes.
    for(const x of [390,442]) {
      box(x-5,147,9,17,ink);box(x-4,148,7,14,'#46273c');
      box(x-4,148,1,12,'#916174');
      for(const y of [147,159]) {
        box(x-6,y,11,4,'#2d1c33');box(x-5,y,9,1,'#b37d72');
      }
    }
    for(let i=0;i<3;i++) {
      box(393-i*2,161+i*3,45+i*4,3,'#1a1529');
      box(394-i*2,161+i*3,43+i*4,1,'#805366');
    }
    // Mixing benches with copper coils and a glass condenser.
    for(let x of [16,98]) {
      desk(x,194,45);
      for(let i=0;i<5;i++) {
        const a=x+4+i*8,b=191-(i*7%5);
        box(a,b-5,3,6,'#74b7ae');
        box(a-1,b,5,6,'#317272');
        box(a,b+2,3,3,[aqua,'#dbbf72','#ec9165'][i%3]);
        box(a-1,b-5,5,1,ivory);
      }
    }
    box(19,210,12,21,ink);box(20,212,10,15,'#18706d');
    box(22,213,2,13,'#b7f3ce');box(26,215,3,8,'#386b74');
    for(let a of [17,100]) {
      box(a,250,43,20,ink);box(a+1,251,41,17,'#335668');
      for(let n=0;n<7;n++) box(a+4+n*5,254,2,10,'#162a38');
    }
    // A causeway across a dark channel; it leads around the upper shutter.
    for(let i=0;i<9;i++) {
      const a=320+i*16;
      box(a,224,16,16,'#302237');
      for(let k=0;k<2;k++) {
        box(a+k*8,224,7,16,'#885141');
        box(a+k*8+1,224,1,16,'#bc7b51');
        box(a+k*8+2,226,2,2,'#503042');
      }
      if(i<3||i>5) {
        box(a,223,16,2,'#daa468');box(a,239,16,2,'#52303a');
      } else {
        box(a,207,16,17,'#4d4151');box(a+1,208,14,16,'#826050');
        box(a,240,16,13,'#5c4851');box(a+1,240,14,11,'#765343');
      }
    }
    for(let a of [342,440]) {
      arch(a,197,13,'#133648');
      box(a-8,201,16,21,'#1d4c64');
      box(a-10,202,21,3,'#443a54');
    }
    // Aqueduct. Recess the banks, darken the undercroft of the span and
    // notch each crossing plank. Support piles are outside the walk lane.
    for(const x of [320,416]) {
      box(x,205,48,5,'#0a1525');box(x,205,48,1,'#455567');
      box(x,240,48,9,'#060f1fa6');box(x,240,48,4,'#100f21aa');
      for(let n=0;n<48;n+=8) {
        box(x+n+1,224,1,13,'#e8a869');box(x+n+6,224,1,14,'#542e31');
        box(x+n+2,230+(n%3),3,1,'#af6a46');
        box(x+n+2,236,2,2,'#442837');box(x+n+2,236,1,1,'#f6bd73');
      }
    }
    for(let i=0;i<6;i++) {
      const x=368+i*8;
      box(x,208,8,44,'#382537');
      box(x+1,208,7,43,i%2?'#8b5643':'#7b4437');
      box(x+2,209,1,41,'#b5744b');
      box(x+4,212+(i*3)%11,1,17,'#502e305f');
      for(const y of [210,248]) {
        box(x+3,y,2,2,'#382435');box(x+3,y,1,1,'#ffbe6d');
      }
    }
    for(const y of [216,239]) for(const x of [321,366,417,461]) {
      oval(x,y+6,6,2,'#060713a6');
      box(x-3,y-3,7,11,'#0d1527');box(x-2,y-3,5,9,'#693f38');
      box(x-2,y-3,1,9,'#c08759');box(x-3,y+1,7,1,'#d0935a');
      box(x-3,y-4,7,3,'#432738');box(x-2,y-4,5,2,'#be895b');
    }
    for(const x of [321,417]) for(let n=3;n<43;n++) {
      const y=215+Math.floor(5*Math.sin(n*Math.PI/45));
      box(x+n,y,1,2,'#1a1421');box(x+n,y,1,1,'#c5956c');
    }
    // Stairwell cut into the foreground ledge.
    box(207,241,51,36,ink);
    for(let i=0;i<6;i++) {
      box(210+i*2,242+i*5,45-i*4,5,'#343046');
      box(210+i*2,242+i*5,45-i*4,1,'#a79887');
      box(211+i*2,243+i*5,43-i*4,1,'#6f6475');
    }
    ribs();
    for(let x of [192,264]) column(x,260);
    for(let x of [136,328]) column(x,90);
    for(let y of [104,184]) for(let x of [200,280]) column(x,y+3);
    for(let [x,y,h] of [[12,27,37],[140,83,31],[29,102,16],[313,21,28],[463,7,31],
      [297,178,24],[163,172,16],[358,180,29],[451,179,35],[135,253,22],[89,264,22]]) ivy(x,y,h);
    box(0,277,W,11,dark);
    for(let k=0;k<W;k+=16) {
      box(k,272,16,2,'#454156');
      box(k,275,15,2,'#2f2d46');
      box(k+1,277,13,3+k%7,'#1d2037');
    }
    for(let x of [6,25,155,311,459]) chain(x,262,26);
    nightLights();
  }

  // Silhouettes, not palette swaps: pointed mantle, plumed visor, high
  // collar and a pair of inspection lenses. The clock animates the fixtures;
  // the case *state*, not the clock, controls all verdicts and status lights.
  const atlas = {
    hero: [
      '.......###.......',
      '.....##ppp#......',
      '....#pwwwwp#.....',
      '...#pwwwppwp#....',
      '..#pwwppgggwp#...',
      '..#wwpg####gp#...',
      '.#pwp#dddddd#p#..',
      '.#wp#ddwddwd#p#..',
      '.#wp#ddwddwd#p#..',
      '.#ppg#dddddd#g#..',
      '..#gppg####gp#...',
      '..#wpppgppgps#...',
      '.#wwpsspggpssp#..',
      '.#wpssdsggpspp#..',
      '#wwpsd#sssd#ppp#.',
      '#wppsd#ddsd#spw#.',
      '#ppssg#gdgg#gsp#.',
      '#sssg#ddddd#ggs#.',
      '.###pwwgggwwp##..',
      '....#########....'
    ],
    back: [
      '.......###.......',
      '.....##ppp#......',
      '....#pwwwwp#.....',
      '...#pwwwwwpp#....',
      '..#pwwwwwwppp#...',
      '..#wwpppppggp#...',
      '.#pwpgggggggp#...',
      '.#wpppssspppp#...',
      '.#wpppssssppp#...',
      '.#ppgppsspppg#...',
      '..#gppggggggp#...',
      '..#wppppgppps#...',
      '.#wwppggwggpsp#..',
      '.#wppgssgssgpp#..',
      '#wwpssgggggsppp#.',
      '#wppssppgppsspp#.',
      '#ppsssppgppsssp#.',
      '#sssggggggggggs#.',
      '.###pwwgggwwp##..',
      '....#########....'
    ],
    guard: [
      '........######....',
      '......##rrrro#....',
      '.....#rorroop##...',
      '....##oo##ooo#....',
      '....#gggg#..#.....',
      '...#ptttbgg##.....',
      '..#ptttttttbb#....',
      '.#gggggggggggg#...',
      '.#gg#########g#...',
      '.#tb#ddwwddwwb#...',
      '.#tb#ddwwddwwb#...',
      '..#tb#########....',
      '.##gtttbbggtb###..',
      '#pggtbbggggbgggp#.',
      '#gggbtbbppbbgggt#.',
      '##bbbgbggggbbb##..',
      '.#btb#bbbbbb#gb#..',
      '.#ggg#ggppgg#gg#..',
      '.#bbb#bggggb#bb#..',
      '..#############...'
    ],
    chief: [
      '..#############..',
      '.#rrrrrrooorrrr#.',
      '.#rrrrooggorrrr#.',
      '..#pppppggpppp#..',
      '..#ddddddddddd#..',
      '...#gggggggggg##.',
      '...#bb#ddwddwd#..',
      '...#bb#ddwddwd#..',
      '....#b#dddddd#...',
      '..###gg######....',
      '.#oggorrrgrro##..',
      '.#rrrroprgrrggr#.',
      '.#orr#rpogrr#rr#.',
      '.#oro#rrrgrr#rr#.',
      '#rroo#gggpgg#go#.',
      '#rrrorrrrgrrrro#.',
      '#rooorrrrgrrrro#.',
      '#rooorrrrgrrrro#.',
      '#gggggggggggggg#.',
      '.##############..'
    ],
    trainer: [
      '....###..........',
      '...#aca#.........',
      '....###..........',
      '.....#...........',
      '....#######......',
      '...#aaaaacc#.....',
      '..#bbaaacccc#....',
      '..#bb#######b#...',
      '..#b#accc#accc#..',
      '..#b#acca#acca#..',
      '...#b####d####...',
      '....#bbddddd#....',
      '...#pwwaaaa##....',
      '..#pwpccbbcpw#...',
      '..#pw#pcbbcpw#...',
      '..#ww#pcbbcpw#...',
      '..#aa#pgppgpw#...',
      '..#pp#pwaacpw#...',
      '...#pwpa##cpw#...',
      '....###...###....'
    ],
    bot: [
      '.....###.....',
      '......#......',
      '..#########..',
      '.#ppaaaaaab#.',
      '#bb#######ab#',
      '#bb#dwddwdab#',
      '#bb#dwddwdab#',
      '.#bb######b#.',
      '..#bbbbbbb#..',
      '.###ggggg###.',
      '#aa#a###a#aa#',
      '#bb#a#p#a#bb#',
      '.###bbbbb###.',
      '...#######...'
    ]
  };
  const base = {'#':ink,d:dark,p:'#e9cea5',w:ivory,g:brass,t:'#8794ac',b:'#485472',
    r:'#a44254',o:'#632940',a:'#3d8b91',c:aqua,s:'#9c9e9d'};
  const palette = {
    hero: {...base,p:'#efe4cc',w:'#fffbea',g:'#f2b64a',s:'#a1a1af'},
    guard: {...base,o:'#f9913d',r:'#e3523d',t:'#647998',b:'#303c5c',w:'#adf8fa'},
    trainer: {...base,p:'#becdc4',a:'#399591',c:'#96f4da'}
  };
  const chips = ['#7eade7','#e58766','#c992df'];
  const bob = n => Math.round(Math.sin(n));
  const foot = (a,b,dir,h,c) => {
    box(a-5,b-h,4,4,ink);box(a+1,b-2+h,4,4,ink);
    box(a-4+(dir>0?0:-1),b+1-h,3,2,c);box(a+2,b-1+h,3,2,c);
  };
  function person(key,a,b,dir,hop,agent,f) {
    const hero=key==='hero', bot=agent?.slot>=0;
    const pose=bot?'bot':hero&&facing===-cols?'back':key;
    const art=atlas[pose], w=art[0].length;
    const singing = agent?.stage==='singing' && !agent.path.length;
    const swatch = bot ? {...base,a:chips[agent.slot],b:'#465371'} : palette[key]||base;
    const feety=b+4;
    const beat=calm()?0:Math.floor(now/100);
    const resting=hero ? now-stamp>stride : !agent.path.length && now-agent.time>agent.speed;
    // Directional contact shadow. Keep the hero ring and the station
    // emblems ahead of the vertical edges as the player passes behind.
    oval(a+dir*4,b+6,bot?8:12,3,'#02051970');
    if (hero) {
      oval(a,b+5,11,5,dark); oval(a,b+5,10,4,brass);
      oval(a,b+5,8,3,'#4e353a');
      box(a-8,b+7,4,1,ivory); box(a+5,b+7,3,1,ivory);
    } else oval(a,b+5,bot?7:9,3,'#05061899');
    foot(a,feety,dir,hop,bot ? swatch.a : swatch.g);
    const breath=!!beat && resting && (beat+(hero?1:agent.p))%24<7 ? 1:0;
    const top=feety-art.length-hop+(singing?2:0)-breath;
    if(hero && !resting && !calm()) {
      // The travelling mantle streams opposite the stride.
      const rear=a-dir*6;
      for(let i=0;i<6;i++) {
        const x=rear-dir*i,y=top+12+i+(beat%2);
        box(x,y,1,6-i,ink);
        if(i<5) box(x,y+1,1,4-i,'#e4d5bf');
        box(x,y+4-i,1,1,brass);
      }
    }
    sketch(a-Math.floor(w/2),top,art,swatch,dir<0);
    if(key==='guard') {
      // Nox carries his pool of light with him, even on escort duty.
      const x=a+dir*10, y=top+13+(resting?0:bob(beat));
      box(Math.min(a+dir*6,x),y,5,2,brass);
      box(x-3,y,7,8,ink);box(x-2,y+1,5,6,'#cc7b38');
      box(x-1,y+2,3,4,'#ffe997');box(x,y+2,1,3,ivory);
      box(x-3,y+6,7,1,brass);
      if(!resting && !calm()) box(a-dir*7,top+1+beat%2,4,1,'#ed684b');
    } else if(key==='chief' && resting && agent.station==='chief') {
      // Check a docket, dip the quill, resume writing.
      const pen=beat%31, lift=pen<20 ? 0 : 2;
      const x=a+9, y=top+13-lift;
      box(x-4,y,9,8,ink);box(x-3,y+1,7,5,'#e5c88c');
      box(x-3,y+1,7,1,ivory);
      box(x-2,y+3,2+(pen%5),1,'#694245');
      box(x-2,y+5,3,1,'#694245');
      const tip=x+(pen<20?pen%5-2:4);
      for(let i=0;i<6;i++) box(tip+i,y+3-i,1,i<2?1:2,i<2?ink:ivory);
    } else if(key==='trainer' && resting && agent.station==='trainer') {
      const x=a-9,y=top+9+(beat%22<10?2:0);
      box(x-1,y-3,3,6,ink);box(x-2,y+1,5,6,ink);
      box(x-1,y+2,3,4,aqua);box(x-1,y+2,1,2,ivory);
      if(beat%22<5) box(x,y-4-(beat%5),1,1,aqua);
      if(beat%29===11) box(a-6,top+8,8,1,ivory);
    }
    if(hero) {
      const v = top-8+bob(f/2);
      gem(a,v,5,ink); gem(a,v,4,brass); gem(a,v,2,ivory);
      const dx=Math.sign(facing%cols), dy=Math.sign(Math.trunc(facing/cols));
      const u=a+dx*12, l=b+dy*12+3;
      for(let j=0;j<3;j++) {
        box(u-dx*j-(dy?j:0),l-dy*j-(dx?j:0),dy?2*j+1:1,dx?2*j+1:1,ivory);
      }
    } else if(bot) {
      const status = {isolated:red,restricted:flame,supervised:brass,training:aqua,
        cleared:'#a0eba7',released:ivory,singing:brass};
      box(a-1,top,3,2,status[agent.stage]||swatch.a);
      if (singing) {
        const n=f%8;
        box(a+3,top-n-2,3,2,brass);box(a+5,top-n-6,1,5,brass);box(a+6,top-n-6,2,1,ivory);
      }
      if (agent.stage==='training') {
        box(a-5,top-4,11,2,ink);box(a-4,top-4,2+f%8,1,aqua);
      }
    }
    if(agent && now-agent.effect<1200) {
      const radius = 8+Math.floor((now-agent.effect)/180);
      for(let n=0;n<8;n++) {
        const angle = n*Math.PI/4;
        box(a+Math.cos(angle)*radius,top+6+Math.sin(angle)*radius,2,2,bot?swatch.a:brass);
      }
    }
  }
  function lamp(a,b,f,small=false) {
    const hop=(Math.abs(Math.floor(f)+a*7+b))%3;
    if (small) {
      box(a-1,b,3,5,'#dcb788');box(a-1,b-3,3,3,flame);box(a,b-5+hop,1,4,ivory);
      return;
    }
    box(a-2,b,5,10,ink);box(a,b+2,2,6,'#b06e48');
    box(a-5,b-1,11,4,ink);box(a-4,b-1,9,2,brass);
    box(a-3,b-6,7,5,'#e94e24');box(a-2,b-9+hop,5,7,flame);
    box(a+hop-1,b-12+hop,2,5,'#ffaf4b');
    box(a-1,b-5,3,4,'#ffef9a');box(a-2+hop,b-7,2,5,ivory);
    box(a-5+hop*3,b-12-Math.floor(f+a)%5,1,2,'#ffd484');
  }
  function grille(a,b,w,closed,color) {
    if(closed) {
      for(let n=2;n<w;n+=6) {
        box(a+n-1,b,3,17,ink);box(a+n,b,1,16,'#82919d');
      }
      box(a,b+12,w,3,night);box(a+1,b+12,w-2,1,'#768498');
    }
    box(a,b,w,3,ink);box(a,b,w,1,'#9692a1');box(a+2,b+1,w-4,1,color);
    if(closed) {
      box(a+w/2-3,b+8,6,5,'#67464d');box(a+w/2-2,b+7,4,5,color);
      box(a+w/2,b+8,1,2,ink);
    }
  }

  // Observe committed transitions only. Restoring a shift, repainting a
  // paused frame, or enabling animation must never replay an old impact.
  let watch=null, latch=null, strikeAt=-Infinity, slideAt=-Infinity;
  let lastFoot=-Infinity;
  const wakes=[];
  function wipeEchoes() {
    watch=latch=null;
    strikeAt=slideAt=-Infinity;
    wakes.length=0;
    lastFoot=stamp;
  }
  function trackChanges() {
    const count=scene.bell || 0;
    if(calm()) wipeEchoes();
    if(watch!==null && count>watch) strikeAt=now;
    if(latch!==null && latch!==shutter) slideAt=now;
    watch=count;
    latch=shutter;
    if(stamp!==lastFoot && stamp>=0) {
      if(ty(player)===14 && tx(player)>=20 && tx(player)<=28) {
        wakes.push({x:cx(player),at:stamp});
        if(wakes.length>5) wakes.shift();
      }
      lastFoot=stamp;
    }
  }
  function lightFloor() {
    // Small moving pools stop at the first solid tile. Markers, controls
    // and faces are composited later and never dimmed by the light mask.
    function spill(x,y,r,tint) {
      for(let j=-r;j<=r;j+=4) for(let i=-r;i<=r;i+=4) {
        const d=i*i+j*j;
        if(d>=r*r) continue;
        const xx=Math.floor((x+i)/T), yy=Math.floor((y+j)/T);
        if(floor[yy]?.[xx]!=='.' || shutter&&gate(xx,yy)) continue;
        const mx=Math.floor((x+i*.5)/T),my=Math.floor((y+j*.5)/T);
        if(floor[my]?.[mx]!=='.' || shutter&&gate(mx,my)) continue;
        const opacity=d<r*r*.12?'36':d<r*r*.36?'26':d<r*r*.64?'16':'09';
        box(x+i-2,y+j-2,4,4,tint+opacity);
      }
    }
    const [x,y]=tween(previous,player,stamp,stride);
    spill(x,y,28,'#ffca72');
    const guard=crew.get('guard');
    if(guard) {
      const [a,b]=tween(guard.from,guard.p,guard.time,guard.speed);
      spill(a+guard.dir*9,b,24,'#ff922a');
    }
  }
  function submerged(f) {
    // Wake lines trail only actual steps on the wooden crossing.
    for(const {x,at} of wakes) {
      const age=now-at;
      if(age<65 || age>770) continue;
      const r=Math.floor(age/62);
      for(const d of [-1,1]) {
        const y=245+r;
        for(let i=0;i<4;i++) {
          const a=x+d*(r+i);
          if(a<321 || a>459 || a>364&&a<417&&y<255) continue;
          box(a,y+(i<2?1:0),2,1,r<6?'#adf7eb':'#5cc5d3a1');
        }
      }
    }
    // Staggered crests reflect the two spillways. No noise or wall clock.
    for(const x of [342,440]) for(let j=0;j<8;j++) {
      const d=(j*7+f)%18;
      box(x-13+(j*5+f)%22,246+d,3+(j%4),1,d<10?'#75e5e97a':'#5991ab70');
    }
    for(const x of [321,417]) for(let n=3;n<43;n++) {
      const y=238+Math.floor(5*Math.sin(n*Math.PI/45));
      box(x+n,y,1,3,'#191529');
      box(x+n,y,1,1,'#c58a53');
    }
  }
  function dial() {
    const age=now-strikeAt;
    // Four elapsed watches and a single minute hand are readings, not a timer.
    for(let i=0;i<4;i++) {
      const x=235+(i<2?1:-1)*17,y=146+(!i||i===3?-14:14);
      gem(x,y,4,'#161522');
      gem(x,y,3,watch>i?ivory:'#98614a',watch>i?brass:'#292436');
    }
    const angle=(scene.minute || 0)*Math.PI/90;
    for(let i=3;i<=15;i++) {
      const x=235+Math.sin(angle)*i,y=146-Math.cos(angle)*i*.73;
      box(x,y,2,2,'#472838');box(x,y,1,1,ivory);
    }
    if(age>=1450 || calm()) return;
    // A brass resonance runs over the procession stones toward the doors.
    // It follows the bell counter, never an idle animation or pointer event.
    const t=age/1450;
    const fade=t<.28?'bd':t<.65?'84':t<.89?'4c':'24';
    for(let i=0;i<96;i++) {
      const a=Math.PI*i/48;
      const r=13+Math.round(209*t);
      const x=235+Math.sin(a)*r,y=145-Math.cos(a)*r*.71;
      if(floor[Math.floor(y/T)]?.[Math.floor(x/T)]!=='.') continue;
      box(x-1,y,i%3?2:4,1,'#ffde8a'+fade);
      if(i%4===0) box(x,y-1,1,3,'#ffeaba'+fade);
    }
    if(age<640) aura(232,144,30+Math.floor(age/16),brass);
  }
  function liftGate() {
    const t=Math.min(1,(now-slideAt)/560);
    const travel=calm()?1:1-(1-t)**3;
    const tint=shutter?red:aqua;
    for(const x of [380,420]) {
      box(x-4,85,9,26,ink);box(x-3,86,7,24,'#474255');
      box(x-3,86,1,24,'#a79a99');
      chain(x,83+(shutter?1:-1)*Math.round(travel*8)%4,20);
      gem(x,91,5,ink); gem(x,91,4,'#928594','#3d3650');
      const a=travel*Math.PI*2;
      box(x+2*Math.sin(a),90+2*Math.cos(a),2,2,brass);
      box(x-4,107,9,3,'#64586a');box(x-4,107,8,1,'#9290a0');
    }
    // The threshold always shows the actual collision state, including
    // the first frame. Only the moving gate above it has visual inertia.
    const y=96-Math.round(12*(shutter?1-travel:travel));
    if(shutter || travel<1) grille(384,y,32,true,tint);
    box(384,96,32,3,ink);box(385,97,30,1,tint);
    if(shutter) {
      box(384,109,32,3,ink);box(384,110,32,1,red);
      if(t>.4 && t<1) for(let i=0;i<10;i++) {
        box(383+i*4,109-(1+i%4)*(t-.4)*4,2,1,'#e7cba68e');
      }
    }
  }
  function life(f) {
    dial();
    for(const [a,b] of torches) lamp(a,b,f);
    for(let a of [175,181,282,288,215,220,244,249]) lamp(a,a<190||a>260?33:47,f,true);
    for(let j=0;j<4;j++) {
      const n=(j*5+f)%11;
      box(22+(j*5)%7,225-n,1,2,aqua);
      box(423+j*7,259-((f+j)*5)%13,7,1,'#35728a');
      box(182+(j*7+f)%11,143+j*2,3+j,1,'#75cecc88');
    }
    for(let x of [342,440]) {
      for(let i=-6;i<=6;i+=3) {
        const n=(i+f+7)%7;
        box(x+i,205,2,15,'#3388a4');
        box(x+i,205+n*2,1,4,'#9cdbda');
      }
      box(x-10,219,20,1,aqua);box(x-8,221,16,1,'#85c0d3');
      for(let i=0;i<12;i++) box(x-18+(i*7+f)%33,243+(i*13+f)%29,3+i%5,1,i%2?'#22647a':'#347f91');
    }
    submerged(f);
    for(let i=0;i<23;i++) {
      const a=200+(i*53+Math.floor(f/3))%67,b=41+(i*13+91-f%91)%91;
      box(a,b,1,1,i%2?'#ffdb9f66':'#ffecbf99');
    }
    const alert = scene.alarm==='critical' ? red : scene.alarm==='warning' ? flame : aqua;
    const lit = scene.doors?.altar, open = scene.doors?.exit;
    if (lit) {
      aura(232,37,35,brass);
      for(let i=0;i<12;i++) box(218+(i*11)%30,54-(i*17+f)%37,1,3,ivory);
    }
    for(let i=0;i<3;i++) {
      const a=344+48*i;
      const occupied = [...crew.values()].some(n=>n.slot===i && n.station==='cell');
      box(a-9,34,19,2,occupied ? '#a0c5db' : aqua);
    }
    // Night watch bell. Its lens reflects the highest *observed* risk.
    box(257,145,14,10,ink);box(259,146,10,7,'#79534b');
    box(257,145,14,2,brass);box(262,139,4,6,brass);
    gem(264,141,4,ink);gem(264,141,3,alert);
    box(262,150,5,2,alert);
    // A real shortcut seals, not the only route. The western side door and
    // the water bridge stay open for review, appeal and reassessment.
    liftGate();
    if(shutter || alert===red) aura(415,138,23+f%3,red);
    box(371,130,7,14,ink);box(372,132,5,6,shutter?red:aqua);
    box(373,139,3,3,'#93605d');
    oval(408,147,9,9,ink);oval(408,147,7,7,'#835060');
    for(let j=0;j<6;j++) {
      const k=(j+(shutter?0:f*.03))*Math.PI/3;
      box(407+Math.cos(k)*7,146+Math.sin(k)*7,3,3,'#c27a6d');
    }
    gem(408,147,4,shutter?red:aqua,ink);
    grille(216,249,32,!open,open?brass:'#786579');
    if(open) {
      for(let i=0;i<3;i++) {
        const n=(i*5+f)%16;
        box(230,251+n,5,1,ivory);box(231,252+n,3,1,brass);
      }
    }
    rites(f);
  }

  // The lower register of each workbench is the public exercise; the upper
  // register is the separate control sheet. A dark socket is unmeasured,
  // never a failed test. Render only results supplied by the shift engine.
  function bench(a, test) {
    for (let k=0;k<8;k++) {
      const x=a+4+k*5;
      const control=test?.control?.[k], trial=test?.evidence?.[k];
      box(x,253,3,12,'#142639');
      box(x,254,3,3,control ? (control.ok ? ivory : red) : '#425363');
      box(x,259,3,5,trial ? (trial.ok ? aqua : flame) : '#315464');
    }
  }
  function rites(f) {
    const events=scene.events||{};
    // Signal cords of the three cells, and a trace of the missing voice.
    const cases=scene.cases||[];
    for (let i=0;i<3;i++) {
      const bot=cases[i];
      if (!bot) continue;
      const x=344+48*i, tint=chips[i];
      const atAltar=bot.station==='altar';
      if(i===0 && scene.bell>=1) {
        // The first watch is a historical record. Late readmission lights
        // the live seal below, but cannot retroactively fill the missed beat.
        box(196,46,9,2,ink);box(198,40,5,6,'#97745d');box(198,40,2,6,'#dfbb8c');
        if(events.gap) {
          box(199,38,2,3,ink);box(194,46,13,2,'#483340');
        } else {
          aura(200,38,13,brass);lamp(200,40,f,true);
        }
      }
      const light=atAltar ? brass : bot.stage==='isolated' ? red : bot.heard ? tint : '#514759';
      gem(x,10,4,ink);gem(x,10,3,light,ink);
      if (bot.source) box(x-1,9,3,3,ivory);
      if(atAltar) {
        const a=200+i*32;
        // The lit seal is a decision. The body still has to walk here.
        gem(a,56,5,'#261c2e');gem(a,56,4,tint,'#583b3b');
        box(a-1,55,3,3,ivory);
        for(let n=0;n<4;n++) box(a-5+n*3,49-(f*2+5*n)%22,1,2,tint);
      }
      if (bot.source && bot.station!=='altar') {
        box(57+i*13,117,10,4,'#1b182a');
        box(59+i*13,118,6,2,tint);
      }
    }
    if(events.strike && !events.reset || events.duplicate && !events.reconciled) {
      const hot=events.strike&&!events.reset ? red : flame;
      aura(73,151,24+f%3,hot);
      box(83,134,6,10,ink);box(85,135,2,5,hot);box(85,141,2,2,ivory);
      box(53,159,38,2,hot);
    } else if (events.reconciled || events.reset) {
      gem(90,153,4,ink);gem(90,153,3,aqua,ink);
    }
    if(events.meal) {
      // Three rations at the bridge landing after the second bell.
      desk(353,198,20);
      for(let i=0;i<3;i++) {
        const x=355+i*6;
        box(x,194,5,4,'#763e2f');box(x,194,5,2,'#ffcb78');
        box(x+1,193,3,1,ivory);box(x+1,197,3,1,'#d88c5d');
      }
    }
    if(scene.alarm==='critical') {
      aura(264,143,24+f%3,red);
      for (let i=0;i<3;i++) {
        const x=264+(i-1)*6;
        box(x,129+Math.abs(i-1)*2,2,4,red);
      }
      box(395,128,2,33,red);box(396,158,44,2,'#b34049');
    }
    if (scene.choir?.performed) {
      // Three beams and a spray of embers only after the engine records song.
      for(let i=-1;i<=1;i++) {
        const x=232+i*32;
        for(let j=0;j<54;j++) {
          const a=x+Math.floor(i*(j-53)*.55), d=2+Math.floor(j*.18);
          box(a-d,21+j,2*d,1,'#ffdf7f1d');
          box(a,21+j,1,1,'#ffed9a33');
        }
        for(let n=0;n<6;n++) box(x-7+n*3,66-(n*13+f*2)%45,1,2,ivory);
      }
      for(let i=0;i<7;i++) for(const x of [219,245]) {
        const y=221-i*19-(f%19);
        gem(x,y,2,brass);
      }
      for(let i=0;i<9;i++) box(193+i*10,37-(i*17+f)%34,2,2,brass);
    }
    bench(17,cases[1]);
    bench(100,cases[2]);
  }

  const icons = {
    chief:['#..#..#','##.#.##','.#####.','.#####.','.#####.','.......','.#####.'],
    altar:['...#...','...#...','.#####.','...#...','...#...','...#...','..###..'],
    cell: ['#######','.#.#.#.','.#.#.#.','.#.#.#.','.#.#.#.','.#.#.#.','#######'],
    guard:['.#####.','#..#..#','#..#..#','#.....#','.#...#.','..#.#..','...#...'],
    archive:['##...##','#.###.#','#..#..#','#..#..#','#..#..#','###.###','...#...'],
    quarantine:['..###..','.#...#.','.#...#.','#######','###.###','###.###','.#####.'],
    trainer:['..###..','..#.#..','..#.#..','.#...#.','.#.###.','#.#####','#######'],
    exit:['...#...','....#..','.....#.','#######','.....#.','....#..','...#...']
  };
  let hintKey = '', lead = [];
  function guide(f) {
    const p = scene.nextStation;
    if (!move.length && idOf(p) && active!==p) {
      const target = tile(...posts[p]);
      const key = player+':'+target+':'+shutter;
      if (hintKey!==key) {
        lead = route(player,target,1) || [];
        hintKey=key;
      }
      let i=0;
      for (const n of lead) {
        const lit=((i++-f+6000)%6+6)%6;
        if (lit===0) gem(cx(n),cy(n),2,aqua);
        else box(cx(n)-1,cy(n)-1,2,2,'#72e5d294');
      }
    }
    for (const n of move) box(cx(n)-1,cy(n)-1,3,3,'#ffe2a8cc');
    if (move.length) gem(cx(move.at(-1)),cy(move.at(-1)),5,ivory,ink);
  }
  function markers(f,px,py) {
    for(const id of names) {
      const p=tile(...posts[id]), x=cx(p), y=cy(p);
      const chosen=active===id, goal=scene.nextStation===id, col=goal?aqua:chosen?brass:'#e0c69f';
      let b=y-(id==='cell'?43:16)-(goal?bob(f/2):0);
      // Never place the sign over the player's face or a passing actor.
      const overlaps = h => (Math.abs(x-px)<16 && h>py-35 && h<py+17) ||
        badges.some(point=>Math.abs(x-point.x)<15 && Math.abs(h-point.y)<18);
      if (overlaps(b)) b=[y+14,y-36,y+31,y-47,y+46].find(h=>h>12&&h<H-9&&!overlaps(h)) ?? b;
      if(goal) aura(x,b,18,aqua);
      box(x-7,b-5,15,11,ink);box(x-5,b-7,11,15,ink);
      box(x-6,b-5,13,11,col);box(x-5,b-6,11,13,col);
      if(!goal && !chosen) {
        box(x-5,b-4,11,9,ink);box(x-4,b-5,9,11,ink);
      }
      sketch(x-3,b-3,icons[id],{'#':goal||chosen?ink:col});
      if (goal) {
        for (let k=0;k<3;k++) box(x-2+k,b-11+k,5-2*k,1,aqua);
      }
      badges.push({x,y:b,id,p});
    }
  }
  function foreground(px,py) {
    // Only the feet can pass behind the near lip. Draw the upright in a
    // thin lower strip rather than reprinting a column over a face or clue.
    for(const y of [104,184]) for(const x of [200,280]) {
      const above=Math.abs(px-x)<13 && py<y;
      if(above && py+7>=y-10) {
        box(x-8,y-8,16,4,'#12162a');box(x-7,y-8,14,1,'#89859b');
        box(x-6,y-7,12,2,'#565571');
      }
    }
    for(const x of [321,366,417,461]) if(Math.abs(px-x)<10 && py>=227 && py<=236) {
      box(x-3,236,7,8,ink);box(x-2,236,5,7,'#714333');
      box(x-2,236,5,2,'#d09a5d');box(x-3,240,7,1,brass);
    }
  }
  function occupants(f) {
    const [px,py,hop]=tween(previous,player,stamp,stride);
    // Passing sprites politely yield; the player is always drawn last.
    const list=[...crew.entries()].sort((a,b)=>ty(a[1].p)-ty(b[1].p));
    const taken=[];
    for(const [key,a] of list) {
      let [u,v,h]=tween(a.from,a.p,a.time,a.speed);
      if(Math.abs(px-u)<17 && Math.abs(py-v)<13) {
        // In the last verse the centre singer steps forward instead of
        // squeezing against a neighbour to make room for the mantle.
        if(a.station==='altar' && a.slot===1 && a.p===a.end && Math.abs(px-u)<10) v+=19;
        else u=px+(px>=u?-18:18);
      }
      if(taken.some(([r,s])=>Math.abs(r-u)<11&&Math.abs(s-v)<9)) v-=7;
      taken.push([u,v]);
      person(a.slot<0 ? key : 'bot',u,v,a.dir,h,a,f);
      if(a.slot>=0) {
        if(a.station==='cell' && a.p===a.end) {
          const rod=cx(a.p);
          for (const dx of [-12,-8,8,12]) {
            box(rod+dx-1,45,3,17,ink);box(rod+dx,45,1,16,'#71809b');
          }
          box(rod-14,45,28,2,'#6482a0');box(rod-13,57,27,2,'#34425b');
          box(rod-5,60,11,2,chips[a.slot]);
        }
        else if(a.station==='quarantine' && a.p===a.end) grille(cx(a.p)-10,140,20,true,red);
      }
      const id=a.slot<0 ? key : a.station;
      badges.push({x:u,y:v-5,p:a.p,id,actor:a.slot<0?key:null});
    }
    markers(f,px,py);
    person('hero',px,py,east,hop,null,f);
    foreground(px,py);
  }
  function draw(ms=0) {
    scene=state?.() || {};
    if(Number.isFinite(ms)) {
      if(last!==null && ms>=last && !scene.paused) now+=ms-last;
      last=ms;
    }
    const closed = scene.doors?.quarantine===false;
    if (closed !== shutter && (!closed || !gate(tx(player),ty(player)))) {
      shutter=closed;
      for(const a of crew.values()) {
        if (a.path.length) a.path=route(a.p,a.end)||[];
      }
      if (move.length) {
        const target=intent?.p ?? move[move.length-1];
        move=route(player,target,intent?1:0)||[];
        if(!move.length && (!intent || manhattan(player,intent.p)!==1)) stop();
      }
    }
    cast();
    if (!scene.paused && move.length && now>=nextAt) {
      const n=move.shift();
      if (!walk(n)) stop();
      nextAt=now+stride;
    }
    if(!scene.paused && !move.length && intent && (calm() || now>=nextAt)) arrive();
    sync(active);
    badges=[];
    if(!plate && canvas.ownerDocument?.createElement && screen.drawImage) {
      plate=canvas.ownerDocument.createElement('canvas');
      plate.width=W;plate.height=H;
      ctx=plate.getContext('2d');
      terrain();
      ctx=screen;
    }
    if (plate) screen.drawImage(plate,0,0);
    else terrain();
    const f=calm()?0:Math.floor(now/137);
    trackChanges();
    life(f);
    lightFloor();
    guide(f);
    occupants(f);
  }
  return {draw,step,use,tap,stop,leave,reset,restore,position,stations,actors,walkTo,atlas:mapSnapshot,pathTo};
}
