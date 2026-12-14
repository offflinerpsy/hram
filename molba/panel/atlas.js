// «Мольба» · atlas.js — lightweight pixel-art night map, 480x152 internal canvas.
// One global factory: createAtlas(canvas) -> { paint(view, ms) }. No timers,
// events, resize, fetching or page DOM. Static scenery is cached on an
// offscreen canvas; paint() only stamps dynamic lights, traffic and markers.
function createAtlas(canvas) {
  'use strict';
  const W=480, H=152;
  const M=Math, {floor:fl, round:rd, min:mn, max:mx, abs:ab, sin:sn, cos:cs, PI:pi}=M;
  const tau=pi*2;
  if (!canvas) return null;
  canvas.width=W; canvas.height=H;
  const ctx=canvas.getContext('2d', {alpha:false});
  if (!ctx) return null;

  // deterministic rng for scenery placement
  let seed=20261207;
  const rnd=()=>((seed=(M.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const range=(a,b)=>a+rnd()*(b-a);

  const off=(typeof document!=='undefined'&&document.createElement)
    ? document.createElement('canvas') : null;
  let scenery=null;
  if (off) {
    off.width=W; off.height=H;
    scenery=off.getContext('2d', {alpha:false});
  }
  const g=scenery||ctx;

  const px=(x,y,w,h,c)=>{g.fillStyle=c;g.fillRect(rd(x),rd(y),rd(w),rd(h))};
  const dot=(x,y,c)=>px(x,y,1,1,c);
  // live-context helpers for the dynamic layer
  const pxc=(x,y,w,h,c)=>{ctx.fillStyle=c;ctx.fillRect(rd(x),rd(y),rd(w),rd(h))};
  const dotc=(x,y,c)=>pxc(x,y,1,1,c);

  // soft square glow: layered translucent diamonds, cheap (no gradients)
  function glow(c,x,y,r,col,w){
    const s=w||3;
    for(let i=s;i>=1;i--){
      const q=r*i/s;
      c.globalAlpha=0.10+0.10*(s-i)/s;
      c.beginPath();
      c.moveTo(x,y-q); c.lineTo(x+q,y); c.lineTo(x,y+q); c.lineTo(x-q,y);
      c.closePath(); c.fillStyle=col; c.fill();
    }
    c.globalAlpha=1;
  }

  // ---------- scenery ----------
  function sky(){
    const bands=['#05070f','#070a18','#0a0e22','#0d1229','#111736','#151c42','#1a234f','#202a5c'];
    const bh=H/bands.length;
    bands.forEach((c,i)=>px(0,i*bh,W,bh+1,c));
    // faint milky band
    for(let x=0;x<W;x+=2){
      const y=34+fl(14*sn(x*0.021)+6*sn(x*0.043));
      g.globalAlpha=0.05+0.05*sn(x*0.01);
      px(x,y,2,3,'#8b93c9');
    }
    g.globalAlpha=1;
  }

  let stars=[];
  function makeStars(){
    stars=[];
    for(let i=0;i<130;i++){
      const x=fl(rnd()*W), y=fl(rnd()*86);
      stars.push({x,y,b:rnd()<0.12?2:1,tw:rnd()*tau,sp:0.4+rnd()*1.2});
    }
    // draw the dim base stars into scenery once
    stars.forEach(s=>{ if(s.b===1){ g.globalAlpha=0.55; dot(s.x,s.y,'#cdd6f4'); } });
    g.globalAlpha=1;
    // crescent moon, upper left
    const mx=52,my=26,r=9;
    g.fillStyle='#e8ecff';
    g.beginPath(); g.arc(mx,my,r,0,tau); g.fill();
    g.fillStyle='#131a38';
    g.beginPath(); g.arc(mx-4,my-2,r-1.5,0,tau); g.fill();
    glow(g,mx,my,10,'#c9d2f7',2);
  }

  function pine(c,x,y,h,col,tip){
    for(let j=0;j<h;j++){
      const w=mx(1,rd((j/h)*h*0.30));
      px(x-w,y-j,w*2+1,1,j>h-2?tip:col);
    }
    px(x,y-h-1,1,2,tip);
  }

  function lantern(c,x,y,col){ px(x,y,1,2,col); glow(c,x+0.5,y+1,3,col,2); }

  // Mac: golden temple on a floating stone island (x=.18,y=.62 -> ~86, ~94)
  function macIsland(c){
    const cx=86, top=104;
    // island rock, tapering bottom with hanging roots
    const rock='#2a2536', rockD='#1d1930', moss='#23304a';
    for(let j=0;j<20;j++){
      const w=rd(46*(1-j/26));
      px(cx-w,top+j,w*2+1,1,j%7===3?moss:rock);
    }
    for(let j=20;j<28;j++){
      const w=rd(20*(1-(j-20)/10));
      px(cx-w,top+j,w*2+1,1,rockD);
    }
    for(let i=0;i<7;i++){
      const x=cx+rd(range(-16,16));
      px(x,top+26+rd(range(0,4)),1,rd(range(3,6)),rockD);
    }
    // grass ledge
    px(cx-25,top-2,51,2,'#2e3d5c');
    px(cx-23,top-3,47,1,'#3a4c6e');
    // stepped platform
    px(cx-16,top-6,33,3,'#4a4030');
    px(cx-13,top-8,27,2,'#5c5040');
    // golden temple body
    const gold='#d9a441', goldL='#f2cf7a', goldD='#9a6f2a';
    px(cx-10,top-22,21,14,gold);
    px(cx-10,top-22,21,1,goldL);
    px(cx-10,top-9,21,1,goldD);
    for(let i=0;i<4;i++){ // columns
      px(cx-8+i*5,top-21,1,12,'#f2cf7a');
    }
    // lit doorway
    px(cx-2,top-18,4,9,'#ffd98a');
    glow(c,cx,top-14,6,'#ffcf6e',3);
    // two tiered roofs
    px(cx-13,top-24,27,2,goldL);
    px(cx-12,top-26,25,2,gold);
    px(cx-8,top-30,17,2,goldL);
    px(cx-7,top-32,15,2,gold);
    // finial
    px(cx-1,top-36,2,4,goldL);
    px(cx-1,top-37,2,1,'#ffe9ae');
    glow(c,cx,top-34,8,'#ffd98a',3);
    // lit windows on flanks
    px(cx-13,top-19,2,2,'#ffca6a');
    px(cx+11,top-19,2,2,'#ffca6a');
    px(cx-14,top-14,2,2,'#ffb84d');
    px(cx+12,top-14,2,2,'#ffb84d');
    // small pines and lantern posts on ledge
    pine(c,cx-21,top-2,8,'#1c3a2e','#3f7a55');
    pine(c,cx+19,top-2,7,'#1c3a2e','#3f7a55');
    px(cx-18,top-10,1,5,'#4a4030'); lantern(c,cx-18,top-11,'#ffcf6e');
    px(cx+17,top-10,1,5,'#4a4030'); lantern(c,cx+17,top-11,'#ffcf6e');
  }

  // Linux: jade observatory / citadel with luminous figures (x=.82 -> ~394)
  function linuxCitadel(c){
    const cx=394, top=102;
    // terraced rocky ridge
    const rock='#1e2a33', rockD='#15202a', jade='#2e6e5e', jadeL='#57b992';
    for(let j=0;j<16;j++){
      const w=rd(56*(1-j/22));
      px(cx-w,top+j,w*2+1,1,j%6===2?rockD:rock);
    }
    px(cx-28,top-2,57,2,'#24413e');
    px(cx-26,top-3,53,1,'#2e5450');
    // main tower
    px(cx-6,top-30,13,27,jade);
    px(cx-6,top-30,13,1,jadeL);
    for(let j=4;j<27;j+=5) px(cx-6,top-30+j,13,1,'#254d42'); // banding
    // observatory dome with slit
    g.fillStyle=jadeL;
    g.beginPath(); g.arc(cx,top-31,7,pi,tau); g.fill();
    px(cx,top-38,1,5,'#0d1a16'); // slit
    px(cx-2,top-38,1,1,'#a9f2cd');
    glow(c,cx,top-35,7,'#7de8b8',3);
    // two side towers, stepped jade roofs
    [[-16,16],[-24,9]].forEach(([dx,h])=>{
      px(cx+dx-4,top-h,9,h,jade);
      px(cx+dx-4,top-h,9,1,jadeL);
      px(cx+dx-6,top-h-2,13,2,'#3f8f74');
      px(cx+dx-5,top-h-4,11,2,jadeL);
      px(cx+dx,top-h-6,3,2,jadeL);
    });
    [[16,20],[24,10]].forEach(([dx,h])=>{
      px(cx+dx-4,top-h,9,h,jade);
      px(cx+dx-4,top-h,9,1,jadeL);
      px(cx+dx-6,top-h-2,13,2,'#3f8f74');
      px(cx+dx-5,top-h-4,11,2,jadeL);
      px(cx+dx,top-h-6,3,2,jadeL);
    });
    // lit windows
    for(let j=6;j<26;j+=6){
      px(cx-3,top-30+j,2,2,'#c8ffe4');
      px(cx+2,top-30+j,2,2,'#9ef2c6');
    }
    px(cx-19,top-12,2,2,'#9ef2c6');
    px(cx+18,top-10,2,2,'#c8ffe4');
    // luminous figures on terraces (tiny bright dots)
    [[-14,-1],[-6,-2],[3,-1],[12,-2],[20,-1]].forEach(([dx,dy])=>{
      const fx=cx+dx, fy=top+dy;
      dot(fx,fy,'#dffcee'); dot(fx,fy-1,'#8ef0c4');
    });
    glow(c,cx,top-4,14,'#5fd8a4',4);
    // pines and lanterns
    pine(c,cx-27,top-2,9,'#15302c','#3f8f74');
    pine(c,cx+26,top-2,8,'#15302c','#3f8f74');
    px(cx-23,top-9,1,6,'#254d42'); lantern(c,cx-23,top-10,'#8ef0c4');
    px(cx+22,top-9,1,6,'#254d42'); lantern(c,cx+22,top-10,'#8ef0c4');
  }

  // Cloud: small ember orrery cloud (x=.50,y=.29 -> ~240, ~44)
  function cloudOrrery(c){
    const cx=240, cy=46;
    const cloud='#3a4266', cloudL='#576191';
    // puffy pixel cloud
    [[-12,2,9],[-6,-2,8],[3,-3,8],[10,1,8],[-2,3,10],[7,3,8]].forEach(([dx,dy,w])=>{
      g.fillStyle=cloud;
      g.beginPath(); g.arc(cx+dx,cy+dy,w,0,tau); g.fill();
    });
    px(cx-14,cy+3,29,3,cloud);
    px(cx-11,cy+2,23,1,cloudL);
    // ember orrery: ring of ember pixels + warm core
    g.fillStyle='#ff9d47';
    g.beginPath(); g.arc(cx,cy-2,2,0,tau); g.fill();
    glow(c,cx,cy-2,8,'#ff9d47',4);
    glow(c,cx,cy,16,'#4a5480',3);
  }

  // static path layers baked into scenery (faint even when quiet)
  function quad(x0,y0,cx,cy,x1,y1,t){
    const u=1-t;
    return [u*u*x0+2*u*t*cx+t*t*x1, u*u*y0+2*u*t*cy+t*t*y1];
  }
  function bakedPath(c,x0,y0,cx,cy,x1,y1,col,step){
    for(let t=0;t<=1;t+=step){
      const [x,y]=quad(x0,y0,cx,cy,x1,y1,t);
      c.globalAlpha=0.20; dot(rd(x),rd(y),col);
    }
    c.globalAlpha=1;
  }

  const MAC={x:86,y:86}, LIN={x:394,y:86}, CLD={x:240,y:40};
  const P_MACLIN=[MAC.x+12,MAC.y-6,240,54,LIN.x-12,LIN.y-6];
  const P_LINMAC=[LIN.x-12,LIN.y-6,240,113,MAC.x+12,MAC.y-6];
  const P_CLDMAC=[CLD.x,CLD.y+6,150,44,MAC.x+4,MAC.y-16];

  // The constellations, facets and reflections never need per-frame work.
  function valley(){
    for(let x=0;x<W;x++){
      const snow=rd(92+11*sn(x*.056)+4*sn(x*.172)+3*sn(x*.27));
      const front=rd(101+10*sn(x*.06+2)+2*sn(x*.16));
      px(x,snow,1,124-snow,'#273156');
      px(x,snow,1,1+rd(1+sn(x*.17)),'#38416c');
      px(x,front,1,119-front,'#151f3c');
    }
    px(0,119,W,33,'#121d36');
    for(let y=119;y<152;y++){
      for(let j=0;j<8;j++){
        px(range(0,W),y,range(1,11),1,y%4?'#1a2944':'#22375a');
      }
      px(239+range(-13,11),y,range(1,8),1,y%3?'#484063':'#846776');
    }
    for(let x of [3,10,16,28,36,145,155,162,314,325,340,448,457,462,476]){
      pine(g,x,119,rd(range(6,19)),'#11182f','#233453');
    }
    for(let side of [0,1]){
      const points=[[104,24],[131,14],[148,28],[178,21],[195,36]];
      let prev=null;
      for(let [a,b] of points){
        const x=side?480-a:a, y=side?b+3:b;
        if(prev){
          for(let j=1;j<23;j++){
            const u=j/23;
            dot(x*(1-u)+prev[0]*u,y*(1-u)+prev[1]*u,'#302f52');
          }
        }
        px(x-1,y,3,1,'#968ccc');px(x,y-1,1,3,'#b5a9d9');dot(x,y,'#fff0cc');
        prev=[x,y];
      }
    }
  }
  function terraces(x,y,left){
    const lit=left?'#f2b667':'#6fd7b0', stone=left?'#544150':'#29515a';
    for(const dir of [-1,1]){
      for(const [i,h] of [[28,10],[36,6],[20,7]]){
        const a=x+dir*i;
        px(a-2,y-h,5,h,stone);
        px(a-3,y-h-1,7,1,lit);
        px(a-2,y-h-3,5,2,stone);
        px(a,y-h-4,1,1,lit);
        px(a-1,y-h+1,1,2,lit);
        dot(a+1,y-2,lit);
      }
      const r=x+dir*32;
      px(r,y+3,3,15,stone);
      px(r+1,y+4,1,20,stone);
      dot(r+1,y+8,lit);
    }
    px(x-41,y,82,1,stone);
    px(x-33,y,66,1,lit);
    for(let i=0;i<5;i++){
      px(x-3-i,y+1+i*2,7+2*i,1,stone);
      px(x-3-i,y+2+i*2,7+2*i,1,'#10162d');
    }
  }
  // A procession represents observed completions on this device. Its size is
  // bounded, so a larger swarm does not allocate a sprite for every worker.
  function procession(x,y,t,power,col){
    if(!power)return;
    const n=3+fl(power*4);
    for(let j=0;j<n;j++){
      const u=(j/n+t/7500)%1, side=j%2===0?1:-1;
      const a=rd(x+side*(41-34*u)), b=rd(y-(u>.78?2:0));
      const step=fl(t/240+j)%2;
      pxc(a-1,b-4,3,4,'#111931');
      pxc(a-1,b-6+step,3,3,col);
      pxc(a-2,b-2,5,2,col);
      pxc(a,b-5+step,1,1,'#322b43');
      pxc(a-2+step*3,b,2,1,'#d2c9df');
    }
    for(let j=0;j<4;j++){
      const u=(j/4+t/3600)%1;
      const a=rd(x+7*sn(j*2+t*.002)),b=rd(y-33-u*25);
      ctx.globalAlpha=1-u;
      pxc(a,b,2,2,col);
      pxc(a,b+2,1,2,col);
    }
    ctx.globalAlpha=1;
  }

  function buildScenery(){
    seed=20261207;
    sky(); makeStars();
    valley();
    for(const track of [P_MACLIN,P_LINMAC,P_CLDMAC])
      bakedPath(g,...track,'#b7acf7',.016);
    cloudOrrery(g);
    linuxCitadel(g);
    macIsland(g);
    terraces(MAC.x,104,true); terraces(LIN.x,102,false);
  }
  if (g) buildScenery();

  // ---------- dynamic layer ----------
  function packet(c,path,phase,col,gap){
    for(let k=0;k<gap;k++){
      const t=(phase+k/gap)%1;
      const [x,y]=quad(path[0],path[1],path[2],path[3],path[4],path[5],t);
      const xi=rd(x), yi=rd(y);
      for(let j=1;j<=5;j++){
        const u=t-j*.009;
        if(u<0)break;
        const [a,b]=quad(...path,u);
        ctx.globalAlpha=.82-j*.13;pxc(a,b,3,1,col);
      }
      ctx.globalAlpha=1;
      glow(c,xi,yi,5,col,2);
      pxc(xi-1,yi-1,3,3,col);dotc(xi,yi,'#fff8ed');
    }
  }

  function marker(c,lx,ly,col){
    // pixel bracket frame around the landmark + soft halo: visually distinct
    const cloud=lx===CLD.x,w=cloud?24:44,y0=ly-(cloud?23:32),y1=ly+(cloud?13:23);
    for(const side of [-1,1]){
      const edge=lx+side*w;
      pxc(edge-(side>0?6:0),y0,7,1,col);pxc(edge,y0,1,5,col);
      pxc(edge-(side>0?6:0),y1,7,1,col);pxc(edge,y1-4,1,5,col);
    }
    pxc(lx-3,y0-6,7,1,col);pxc(lx-2,y0-5,5,1,col);
    pxc(lx-1,y0-4,3,1,col);pxc(lx,y0-3,1,1,col);
  }

  function paint(view, ms){
    const v=view||{};
    const t=(typeof ms==='number'&&isFinite(ms))?ms:0;
    ctx.drawImage(off||canvas,0,0);
    // twinkling bright stars (cheap subset)
    for(let i=0;i<stars.length;i++){
      const s=stars[i]; if(s.b!==2) continue;
      const a=0.5+0.5*sn(t*0.001*s.sp+s.tw);
      ctx.globalAlpha=0.35+0.6*a;
      ctx.fillStyle='#ffffff'; ctx.fillRect(s.x,s.y,1,1);
    }
    ctx.globalAlpha=1;

    const macF=!!v.mac, linF=!!v.linux, cldF=!!v.cloud;
    const mp=mn(1,mx(0,+v.macPulse||0));
    const lp=mn(1,mx(0,+v.linuxPulse||0));
    const cp=mn(1,mx(0,+v.cloudPulse||0));

    // orrery embers orbit when cloud is fresh
    if (cldF){
      const n=6;
      for(let i=0;i<n;i++){
        const a=t*0.0009+i*tau/n;
        const x=rd(CLD.x+11*cs(a)), y=rd(CLD.y-2+5*sn(a));
        ctx.fillStyle='#ffb35c'; ctx.fillRect(x,y,1,1);
      }
    } else {
      // static ring, dim
      for(let i=0;i<6;i++){
        const a=i*tau/6;
        ctx.globalAlpha=0.35;
        ctx.fillStyle='#ffb35c';
        ctx.fillRect(rd(CLD.x+11*cs(a)),rd(CLD.y-2+5*sn(a)),1,1);
      }
      ctx.globalAlpha=1;
    }

    procession(MAC.x,103,t,macF?mp:0,'#ffd48b');
    procession(LIN.x,101,t+900,linF?lp:0,'#9df6d5');
    // traffic Mac<->Linux only when linked, both fresh, both pulses > 0
    if (v.linked && macF && linF && mp>0 && lp>0){
      const phase=(t*0.000245)%1;
      packet(ctx,P_MACLIN,phase,'#ffda86',3);
      packet(ctx,P_LINMAC,phase,'#86f7d9',3);
      glow(ctx,(MAC.x+LIN.x)/2,40,10+8*mx(mp,lp),'#b49ae0',3);
    }
    // cloud -> Mac only when cloud && mac fresh and cloudPulse > 0
    if (cldF && macF && cp>0){
      packet(ctx,P_CLDMAC,(t*0.0008)%1,'#ffc07a',2);
      glow(ctx,MAC.x+6,MAC.y-18,6+5*cp,'#ffc07a',2);
    }

    // fresh-data accent: subtle lit chimney/heart glow per landmark
    if (macF) glow(ctx,MAC.x,MAC.y-6,10,'#ffd98a',3);
    if (linF) glow(ctx,LIN.x,LIN.y-8,10,'#7de8b8',3);
    if (cldF) glow(ctx,CLD.x,CLD.y-2,8,'#ffb35c',3);
    // event pulses: brighter halo scaling with intensity
    if (mp>0) glow(ctx,MAC.x,MAC.y-14,12+14*mp,'#ffe9ae',4);
    if (lp>0) glow(ctx,LIN.x,LIN.y-16,12+14*lp,'#a9f2cd',4);
    if (cp>0) glow(ctx,CLD.x,CLD.y-2,10+10*cp,'#ffcf8a',4);

    // selection marker
    if (v.selected==='mac') marker(ctx,MAC.x,MAC.y,'#ffe9ae');
    else if (v.selected==='linux') marker(ctx,LIN.x,LIN.y,'#a9f2cd');
    else if (v.selected==='cloud') marker(ctx,CLD.x,CLD.y+8,'#ffb35c');
  }

  return { paint };
}
