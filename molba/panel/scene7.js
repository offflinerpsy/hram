// The temple is drawn on a small integer grid. Terrain and masonry are cached.
// The server scheduler drives the processions and the lights over each resident.
// Copy of scene.js for P7: the city is untouched. Changes are hit testing (people, roofs,
// the crystal), pointer behaviour (no zoom on a single click, zoom on a mouse double click),
// a plain gold marker and a travelling light for busy figures, and targets() for tests.
function createTemple(canvas, chooseClan, labelClan) {
  const ctx=canvas.getContext('2d',{alpha:false});
  if (!ctx) return null;
  const frame=canvas.parentElement, tip=document.getElementById('target');
  const tracking=document.getElementById('following');
  const trackingName=tracking.querySelector('span');
  const pi=Math.PI, tau=pi*2, {cos,sin,floor,abs,round,min,max,sqrt}=Math;
  const clamp=(x,l,h)=>max(l,min(h,x));
  let seed=1234;
  const rnd=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const range=(low,high)=>low+rnd()*(high-low);
  const world=document.createElement('canvas'), stones=document.createElement('canvas');
  let g=ctx,W=1,H=1,C=0,O=0,R=0,base=0,ratio=1,compact=false;
  let stars=[],fires=[],embers=[],groups=[],beams=[];
  let t=0,last=0,paused=false,sees=true,handle,hover=-1,zoom=1,offsetX=0,offsetY=0;
  let population=0, breath=0, shining=-50;
  const heat=[0,0,0,0,0,0,0,0,0,0].map(()=>-80);
  const rect=(x,y,w,h,c)=>{g.fillStyle=c;g.fillRect(round(x),round(y),round(w),round(h))};
  function poly(list,fill,stroke,width=1){
    g.beginPath();
    list.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));
    if(fill){g.closePath();g.fillStyle=fill;g.fill()}
    if(stroke){g.strokeStyle=stroke;g.lineWidth=width;g.stroke()}
  }
  function segment(x,y,u,v,c,width=1) {
    g.beginPath();g.moveTo(x,y);g.lineTo(u,v);g.strokeStyle=c;g.lineWidth=width;g.stroke();
  }
  function oval(x,y,w,h,fill,stroke,width=1,tilt=0,start=0,end=tau) {
    g.beginPath();g.ellipse(x,y,w,h,tilt,start,end);
    if(fill){g.fillStyle=fill;g.fill()}
    if(stroke){g.strokeStyle=stroke;g.lineWidth=width;g.stroke()}
  }
  function bloom(x,y,r,shade,weight=.8,depth=1) {
    if (r<=0||weight<=0) return;
    g.save();
    g.translate(x,y);g.scale(1,depth);g.globalAlpha*=min(1,weight);
    const n=g.createRadialGradient(0,0,0,0,0,r);
    n.addColorStop(0,shade);n.addColorStop(1,shade+'00');g.fillStyle=n;g.fillRect(-r,-r,2*r,2*r);
    g.restore();
  }
  function sky(y,z,stops){
    const a=g.createLinearGradient(0,y,0,z);
    stops.forEach(([k,c])=>a.addColorStop(k,c));return a;
  }
  function star(x,y,l,light){
    const tips=[];
    for(let i=0;i<8;i++){
      const a=i*pi/4,r=i%2===1?l*.21:l;
      tips.push([x+.76*r*cos(a),y+r*sin(a)]);
    }
    poly(tips,light);
  }
  function pine(x,y,h,color,lit){
    x=round(x);y=round(y);
    rect(x,y-h,1,h,color);
    for(let j=1;j<=h*.9;j++){
      const n=(j/h)**.9*h*.245*(.73+.17*sin(j*36/h)+rnd()*.23);
      const z=y-h+j;
      rect(x-n,z,n*1.88,1,color);
      if(n>2.8&&lit&&rnd()<.32)rect(x+(x>C?-1:1)*n*.91,z,max(1,n*.33),1,lit);
    }
  }
  function landscape() {
    const horizon=base-15;
    const dark='#090f26';
    rect(0,0,W,H,sky(0,horizon,[[0,'#070d21'],[.35,'#14264b'],[.65,'#375486'],[.9,'#bb8492'],[1,'#ffc986']]));
    bloom(C,O+21,R*2.9,'#527dc3',.55,.85);
    bloom(C,O+38,R*1.85,'#514ca5',.52,1.3);
    // Diffuse sheets of auroral light in a curved band above the ridgeline.
    for(let x=0;x<W;x+=2){
      const v=(x-C)/W;
      const bottom=O*.83+20*sin(x*.018)+9*sin(x*.026)-O*.24*cos(v*8);
      const alpha=.5+.36*sin(x*.029)+.14*cos(.14*x);
      g.globalAlpha=.1+alpha*.24;
      rect(x,bottom-85,2,131,sky(bottom-85,bottom+46,[[0,'#3091c000'],[.48,'#44c6bf55'],[.65,'#76f7e3'],[.69,'#4dc0de99'],[1,'#3018a600']]));
    }
    g.globalAlpha=1;
    for(let i=0;i<W*.86;i++){
      const x=range(0,W),y=range(0,horizon-10);
      if(rnd()<.22)stars.push([x,y,rnd()*5,rnd()]);
      else rect(x,y,1,1,['#8bc2cf66','#d0dffd88','#ffe8d699','#6e9cd166'][floor(rnd()*4)]);
    }
    // Scraps of lit cloud, on the far side of the mountains.
    for(let n=0;n<32;n++){
      const a=range(-12,W), b=range(horizon*.48,horizon-7), w=range(12,61);
      g.globalAlpha=range(.12,.42);
      for(let j=0;j<18;j++) {
        const x=a+range(-w,w);
        const size=range(.6,1.5)*(1-abs(x-a)/w);
        rect(x,b-9*size+rnd()*3,range(5,25),size*5+1,j%4===0?'#ffe6bd':'#d49fa4');
      }
    }
    g.globalAlpha=1;
    for(let ridge=0;ridge<4;ridge++){
      const colors=['#696291','#434d79','#263b60','#142840'];
      const h=1-ridge*.17, dy=6*ridge;
      const phase=rnd()*17;
      let jitter=0;
      for(let x=0;x<W;x++){
        const k=abs(x-C)/C;
        const n=sin(x*.027+phase)*9+sin(x*.082+ridge)*4+cos(x*.186+phase)*1.6;
        jitter=jitter*.75+range(-1.2,1.2);
        const top=round(horizon+dy-13-h*(9+n+k*39+9*sin(x*.048+phase))+jitter-18*k*k);
        rect(x,top,1,horizon+13-top,colors[ridge]);
        if(ridge<3){
          rect(x,top,1,1+max(0,floor(-cos(x*.08+ridge)*5+range(0,1.5))),['#dfacac88','#8f88ad88','#62688a66'][ridge]);
          if(rnd()<.3) rect(x,top+3,1,range(3,17),'#19244236');
        }
        if(ridge>1&&rnd()<.4&&k>.19)pine(x,top+2,range(4,13),colors[ridge]);
      }
    }
    rect(0,horizon,W,H-horizon,sky(horizon,H,[[0,'#577590'],[.29,'#284963'],[.92,'#0c162d']]));
    for(let i=0;i<W*1.8;i++){
      const x=rnd()*W, y=horizon+(H-horizon)*rnd()**2;
      rect(x,y,range(1,11),1,rnd()<.45?'#9cfbfb30':'#050d3438');
    }
    // Small isolated monasteries far across the water.
    for(let j=0;j<2;j++) for(let i=0;i<6;i++){
      const x=C+(j?1:-1)*range(R*1.28,C), h=range(9,32),y=horizon-range(0,5);
      const w=range(3,7);
      rect(x-w,y-h,2*w,h+1,'#243557');
      poly([[x-w-3,y-h],[x,y-h-w*1.8],[x+w+3,y-h]],'#182c51');
      rect(x,y-h-w*2,1,7,'#18254a');
      for(let k=0;k<3;k++)rect(x-2+k*2,y-h+3+floor(rnd()*3),1,3,'#ffd18d');
    }
    for(const sign of [-1,1]){
      for(let i=0;i<70;i++){
        const k=rnd()**.38,x=C+sign*(C*(.36+.68*k));
        const y=base+range(3,15),h=(k**4*range(33,97)+range(6,36));
        pine(x,y,h,'#0b1c32','#225066');
      }
    }
    bloom(C,O+R*.85,R*1.7,'#ffd592',.42,.52);
    bloom(C,O,R*1.6,'#5b40be',.28);
    // Two great ruins framing the city, with gold inlay and suspended lamps.
    if(W>555) for(const sign of [-1,1]){
      g.save();g.translate(sign===1?W:0,0);g.scale(-sign,1);
      const d=clamp((W-520)*.22,12,119);
      for (let j=0;j<2;j++){
        const off=j*19;
        poly([[0,0],[d+78-off,0],[d+35-off,10],[d+16-off,29],[d-off,60],[d-off,base+14],[0,base+14]],j?'#070f22':'#122240');
        poly([[d-off-4,base],[d-off-4,65],[d+11-off,28],[d+34-off,8],[d+59-off,0]],null,j?'#324360':'#42607e',1.8);
      }
      for(let i=0;i<5;i++)rect(d-17+i*4,69,1,base-55,i===4?'#6b5d5c':'#20334b');
      for(const y of [58,66,70,base-27,base-21,base-18]){
        rect(d-28,y,33,4,'#0e1833');rect(d-28,y,33,1,'#475173');rect(d-28,y+4,33,1,'#896954');
      }
      for (let i=0;i<12;i++){
        const x=d+15+i*8,l=range(1,22);
        rect(x,0,1,l,'#101d32');rect(x-1,l,3,2,'#24364c');
      }
      g.restore();
      for(let k=0;k<3;k++){
        const x=C+sign*(C-Math.max(d+16,W*.157)-k*28),y=[25,46,18][k];
        lantern(x,y,k===1?1:.7);
      }
    }
  }
  function lantern(x,y,s) {
    segment(x,0,x,y,'#bf9063aa',.8);
    g.save();g.translate(round(x),round(y));g.scale(s,s);
    poly([[-6,3],[0,-4],[6,3],[5,11],[0,15],[-5,11]],'#1b1e36','#e1ae71',1);
    rect(-3,3,6,8,'#da642a');rect(-2,4,4,6,'#ffa645');rect(0,11,1,7,'#ca7c37');
    rect(-6,2,12,1,'#ffd291');rect(-6,11,12,1,'#e5964f');g.restore();
    fires.push([x,y+s*7,6*s,'lamp']);
  }
  function districtLayout() {
    groups=[];people=[];
    const slim=W<590;
    const depth=H-base, radius=min(C-4,402), usable=radius-(slim?41:55);
    const size=clamp(usable/(slim?154:282),.76,1.18);
    const rows=slim?[[.255,-.047],[.751,.006],[.36,.335],[.81,.385],[.56,.704]]:
      [[.14,.012],[.507,-.055],[.85,.02],[.33,.477],[.705,.497]];
    for(let side of [-1,1]){
      rows.forEach(([u,v],i)=>{
        const id=side<0?i:9-i;
        const x=round(C+side*((slim?34:54)+usable*u)),y=round(base+v*depth);
        const scale=size*(slim?(i<2?.83:i<4?.93:1):(i<3?.86:1.03));
        const group={x,y,id,side,scale};
        groups.push(group);
        // One chief on the doorstep and three small teams tending the square.
        const places=[[0,7],[-25,3],[-14,4],[14,4],[25,3],[-28,17],[-14,18],[0,20],[14,18],[28,17]];
        places.forEach(([dx,dy],k)=>{
          const index=id*10+k;
          people[index]={index,group,chief:!k,x:round(x+dx*scale),y:round(y+dy*scale)+2,
            scale:scale*(k?1:1.12),homeX:0,homeY:0,phase:rnd()*tau,walk:0,finished:-100};
        });
      });
    }
    groups.sort((a,b)=>a.y-b.y);
  }
  // Hand-built relief, roof tiles, gold finials and masonry in a distinct palette per house.
  const colors=[
    ['#84474c','#d46c4b','#ffb268'],['#215570','#3087a1','#6de3f2'],['#80583e','#c18a52','#ffdd86'],
    ['#4d4482','#9373dd','#c4abff'],['#35618b','#6999ac','#b4ecff'],['#1a5653','#2c9782','#85ead7'],
    ['#373e74','#6064ba','#a7acff'],['#866033','#c98c3a','#ffda7a'],['#823654','#c04c6c','#ff92a1'],
    ['#502d6e','#8a4eb3','#d2a4ff']
  ];
  function wall(x,y,w,h,roof){
    rect(x,y,w,h,'#131d34');
    rect(x+1,y,w-2,h-2,roof?'#394362':'#273552');
    rect(x+w-6,y,5,h-2,'#18243e');
    for(let r=0;r<h-4;r+=4){
      for(let j=0;j<w-4;j+=7){
        const a=x+2+(j+(r%8?3:0))%(w-3);
        rect(a,y+1+r,min(x+w-a-1,range(2,6)),1,rnd()<.5?'#6f779051':'#0b1a3b52');
      }
    }
    rect(x-2,y+h-3,w+4,3,'#111d32');rect(x-2,y+h-3,w+4,1,'#526786');
  }
  function roof(x,y,w,h,col,curve) {
    const [base,mid,top]=col;
    for(let j=h;j>=0;j--){
      const l=j/h, width=round(w*(.04+Math.pow(l,curve)));
      rect(x-width-1,y-h+j,width*2+3,2,'#101b31');
      rect(x-width,y-h+j,width*2+1,1,base);
      rect(x-width,y-h+j,width+floor(width*.25),1,j%4===0?base:mid);
      if(j%4===0)rect(x-width,y-h+j,2*width+1,1,'#15203999');
      for(const a of [-1,-.42,.42,1])rect(x+a*width,y-h+j,1,1,a>0?'#252542':top);
    }
    rect(x-w-3,y,2*w+7,4,'#111931');
    rect(x-w-3,y,2*w+6,1,'#f0bb75');
    for(const i of [-1,1]){
      rect(x+(w+1)*i-2,y-1,5,2,'#d7975e');
      rect(x+(w+3)*i-1,y-3,2,2,top);
      rect(x+(w+3)*i,y-5,1,2,'#775951');
    }
  }
  function house(place) {
    const {x,y,id,scale:s}=place,col=colors[id],dark='#10182e';
    g.save();g.translate(x,y);g.scale(s,s);
    oval(0,-1,40,9,'#0a132c98');
    const high=id%3!==1, tower=id%2===1?1:-1;
    // Terraced galleries opening on the processional road.
    for(const sign of [-1,1]){
      const h=high?16:19;
      wall(sign<0?-28:10,-h,18,h,false);
      roof(sign*20,-h,11,sign===tower?13:9,col,.92);
      const x0=sign*20;
      for(let a=-1;a<=1;a+=2){
        rect(x0+4*a-2,-h+5,4,7,dark);
        rect(x0+4*a-1,-h+6,2,5,'#feaa51');
        rect(x0+4*a-1,-h+8,2,2,'#fff2a3');
      }
    }
    wall(-14,-27,28,27,true);
    if(high) {
      wall(-9,-38,18,17,true);
      for(const k of [-5,0,5]){rect(k-1,-36,3,6,'#e89852');rect(k-1,-35,2,4,'#ffe9a3')}
      roof(0,-38,14,12+id%4,col,1.35);
    }
    const top=high?-50-id%4:-46;
    rect(-1,top-11,2,15,'#172438');rect(0,top-12,1,11,'#e2a467');
    poly([[1,top-10],[14,top-7],[1,top-3]],col[1],col[2],.7);
    roof(0,-27,19,high?10:19,col,1.12);
    rect(-8,-18,16,18,dark);
    oval(0,-16,8,7,dark);
    oval(0,-15,5.5,5.5,'#feb468');
    rect(-5,-16,10,16,'#fca94d');rect(-4,-14,8,14,'#713843');
    rect(-1,-15,2,15,'#ffdb86');
    rect(-13,-24,2,21,col[2]);rect(11,-24,2,21,col[0]);
    rect(-12,-22,24,1,'#ffc27c');
    for(let k=0;k<3;k++){
      rect(-9-k*2,-3+k*2,18+k*4,2,'#122039');
      rect(-9-k*2,-3+k*2,18+k*4,1,'#a38273');
    }
    star(0,top-12,3,'#fff8bc');
    g.restore();
    bloom(x,y-10*s,23*s,'#ffad4a',.29,.81);
    for(const sign of [-1,1])fires.push([x+sign*18*s,y-9*s,3*s,'window']);
  }
  function town() {
    const a=base-14,b=H-a;
    rect(0,base+14,W,H-base-14,'#0b1528');
    for(let y=a;y<H;y++){
      const u=(y-a)/b,side=C*((compact?.96:.86)+.19*sqrt(u));
      const l=C-side,r=C+side;
      rect(l,y,r-l,1,y%9===0?'#19233a':['#324262','#2c3954','#202e4a','#17243d'][min(3,floor(u*4))]);
      if(y%9===1)rect(l,y,r-l,1,'#8490a247');
      if(y%9===5)for(let x=l+rnd()*10;x<r;x+=16+u*11){
        rect(x,y-4,1,8,'#111e3c74');
        if(rnd()<.46)rect(x+1,y-4,range(2,15),1,'#a0b5c140');
      }
    }
    // A gold-trimmed road widens toward the camera.
    for(let y=base-2;y<H;y++){
      const u=(y-base+2)/(H-base);
      const half=18+(compact?27:69)*u**1.3;
      rect(C-half-1,y,2*half+2,1,'#162039');
      rect(C-half+2,y,2*half-4,1,'#4b4955');
      rect(C-half+4,y,2*half-8,1,'#583643');
      for(const s of [-1,1]){
        rect(C+(half-1)*s,y,1,1,'#f8b966');
        rect(C+(half-5)*s,y,1,1,'#b67c54');
      }
      if(y%7===0)rect(C-half-1,y,2*half+2,2,'#151c3288');
      if(y%7===1)rect(C-half,y,2*half,1,'#cf997178');
    }
    for(let k=0;k<5;k++){
      const yy=base+16+(H-base-20)*k/5;
      const radius=5+k*1.5;
      poly([[C,yy-radius*.55],[C+radius,yy],[C,yy+radius*.55],[C-radius,yy],[C,yy-radius*.55]],null,'#d0a369',1);
      star(C,yy,radius*.47,'#fbe59e');
    }
    for(const step of [4,3,2,1,0]){
      const y=base-14+step*4;
      const w=29+step*4;
      oval(C,y+2,w,9,'#0f182d');
      oval(C,y,w,8.5,'#433858','#ac7857');
      oval(C,y-1,w-2,7.5,null,'#fac67a',.75);
    }
    for(const sign of [-1,1]){
      for(let k=0;k<4;k++){
        const y=base+21+(H-base-15)*k*.235;
        const x=C+sign*(k*(compact?6:15)+31);
        rect(x-3,y-7,7,10,'#111a31');
        rect(x-3,y-7,7,1,'#cea076');rect(x,y-6,1,6,'#796569');
        rect(x-5,y-9,11,2,'#181e34');rect(x-4,y-9,9,1,'#eeb96d');
        fires.push([x,y-10,5+k*.51,'fire']);
      }
      for(let k=0;k<6;k++){
        const x=C+sign*(35+(k%3)*4),y=base+floor(k/3)*5+k%3;
        fires.push([x,y-7,3+rnd()*1.4,'fire']);
        rect(x,y-6,1,6,'#ffce8a');
      }
    }
    for(const group of groups)house(group);
    for(const s of [-1,1]){
      const open=max(0,C-min(388,C-4));
      for(let k=0;k<29;k++){
        const n=k/29,x=C+s*(C-range(-4,open+8)*(1+n*.67)),y=base+(H-base)*n;
        pine(x,y,(compact?16:38)*range(.55,2.1),'#091324','#1d3850');
      }
      if(!compact)for(let i=0;i<9;i++){
        const x=C+s*(C-range(0,C*.16)), y=H+range(4,33);
        pine(x,y,range(40,90),'#060e20','#152d41');
      }
    }
  }
  function setup(){
    const box=frame.getBoundingClientRect();
    const aspect=box.width/max(box.height,1);
    if(!box.width||!box.height)return;
    W=clamp(round(aspect*332),354,1320);
    H=clamp(round(W/aspect),246,900);C=round(W/2);compact=W<590;
    ratio=box.width/W;
    O=round(H*(compact?.305:.288));R=round(min(H*.207,W*.164));
    base=round(H*(compact?.548:.605));
    W=round(W);H=round(H);seed=27771;
    canvas.width=W;canvas.height=H;
    for(const item of [world,stones]){item.width=W;item.height=H}
    ctx.imageSmoothingEnabled=false;
    stars=[];fires=[];embers=[];
    g=world.getContext('2d');landscape();
    g=stones.getContext('2d');districtLayout();town();
    for(let i=0;i<220;i++)embers.push([rnd(),rnd(),rnd(),rnd(),rnd()]);
    g=ctx;clampCamera();render();
  }
  function halo(){
    const y=O+sin(t*.87)*2, size=R*(1+.025*sin(t*.81)+.058*breath);
    const surge=max(0,1-(t-shining)/8);
    g.save();g.globalCompositeOperation='lighter';
    bloom(C,y,size*1.74,'#ff8241',.2+.09*surge);
    bloom(C,y,size*.88,'#ff9f35',.25+.09*breath);
    const source=base-16;
    for(let i=0;i<15;i++) {
      const x=C+(i-7)*1.9, l=sin(t*.83+i);
      poly([[C-3,source],[x,y+9],[x+1+l,y],[C+3,source]],'#ffc35c0a');
    }
    const ribbon=sky(y,source,[[0,'#fffad288'],[.32,'#ffdb8a22'],[.75,'#ffb24c36'],[1,'#ffae28b8']]);
    poly([[C-16,y],[C+16,y],[C+2,source],[C-2,source]],ribbon);
    for(let i=0;i<6;i++){
      const dots=[];
      for(let j=0;j<36;j++){
        const u=j/35;
        dots.push([C+(3+u*13)*sin(9*u+tau*i/6+t*1.51),source-u*(source-y-8)]);
      }
      poly(dots,null,i%2?'#ffe47736':'#ffa44564',.85);
    }
    for(let j=0;j<4;j++){
      const v=(t*.42+j*.25)%1;
      oval(C,source-7-v*24,6+v*14,1+v*3,null,'rgba(255,201,91,'+(.72*(1-v))+')',.9);
    }
    bloom(C,source-1,29,'#ff992f',.54,.48);
    g.restore();
    g.save();g.translate(C,y);g.scale(size/70,size/70);
    oval(0,0,57,57,'#46344a3d','#ffdf8cbb',.9);
    oval(0,0,53,53,null,'#ffc9796b',.8);
    oval(0,0,43,43,'#70434b3b','#f4cd879c',.8);
    oval(0,0,40,40,null,'#ffc377b8',.8);
    oval(0,0,32,32,'#b47b471a','#ffdc868e',.9);
    // Broken gold sectors and alternating cardinal marks.
    for(let i=0;i<16;i++){
      const angle=i*tau/16+t*.068;
      oval(0,0,61,61,null,i%2?'#ffe6a7':'#eaa85d',i%2?.55:1.25,0,angle+.024,angle+.29);
      const x=61*cos(angle),v=61*sin(angle);
      if (i%4===0){bloom(x,v,8,'#ff9918',.72);star(x,v,5,'#fff3bf')}
      else rect(x,v,1,1,'#ffdf8e');
    }
    for(let i=0;i<96;i++){
      const angle=i*tau/96-t*.051;
      const r=i%4?59:55;
      segment(60*cos(angle),60*sin(angle),r*cos(angle),r*sin(angle),'#f9d387ad',.88);
    }
    for(let j=0;j<2;j++){
      const v=(j?-.102:.081)*t;
      for(let i=0;i<8;i++){
        g.save();g.rotate(i*tau/8+v);
        poly([[0,-53],[-9,-32],[0,-13],[9,-32],[0,-53]],null,j?'#ffdf9479':'#ffde9baf',.74);
        if(!j)oval(0,-50,1.3,1.3,'#ffdb7b');
        g.restore();
      }
    }
    for(let i=0;i<8;i++){
      g.save();g.rotate(i*pi/4);
      const r=i%2?64:72;
      poly([[0,-r-6],[-2.6,-r+2],[0,-54],[2.6,-r+2],[0,-r-6]],'#dda267','#ffe1a3',.52);
      rect(0,-r-11,1,2,'#fff7bf');
      g.restore();
    }
    // A rotating faceted quartz, projected from a hexagonal cross-section.
    g.globalCompositeOperation='lighter';
    bloom(0,0,43,'#ffb427',.71);bloom(0,0,23,'#fff1a7',.48);
    star(0,0,43,'#ffd26371');
    g.globalCompositeOperation='source-over';
    const angle=t*.55;
    const verts=Array.from({length:7},(_,j)=>{
      const a=angle+j*pi/3;
      return [cos(a)*14,sin(a)*4.6-2];
    });
    for(let j=0;j<6;j++){
      const u=sin(angle+(j+.5)*pi/3);
      if(u<0)continue;
      const top=u>.82?'#fff6c7':u>.55?'#ffdb65':'#f89c34';
      poly([[0,-29],verts[j],verts[j+1]],top,'#fff2bb',.65);
      poly([[0,30],verts[j],verts[j+1]],u>.72?'#f69629':'#c86823','#ffe591',.75);
    }
    g.globalCompositeOperation='lighter';
    star(-3+cos(t*1.2)*4,-2,10+3*sin(t*2),'#ffffdd');
    bloom(0,0,23,'#ffe995',.44);
    for(let i=0;i<3;i++){
      const axis=.18*sin(t*.17+i*2.1)+[-.48,.44,.02][i];
      const a=t*(.6+i*.13)+i*2.03,radius=83+i*5,small=12+i*3;
      oval(0,0,radius,small,null,i===2?'#ffdf8b84':'#fcc16c6b',.6,axis);
      const x=cos(a)*radius,v=sin(a)*small;
      const p=x*cos(axis)-v*sin(axis),q=x*sin(axis)+v*cos(axis);
      bloom(p,q,6,'#f79a30',.86);star(p,q,3.8,'#ffe79a');
    }
    g.restore();
  }
  function firelight(){
    g.save();g.globalCompositeOperation='lighter';
    for(const [x,y,r,kind] of fires){
      const wave=.87+.085*sin(t*7+x)+.084*cos(t*13+y);
      if(kind==='window'){rect(x,y,2,3,'#f68c3250');continue}
      const h=wave*r,k=kind==='lamp';
      bloom(x,y-2,r*3.4,'#ff701f',wave*.43);
      bloom(x,y-2,r*1.45,'#ff9d30',.54);
      if(!k){
        rect(x-1,y-h*.55,3,h*.55,'#efa431');
        rect(x,y-h,1,h,'#ffc94b');
        rect(x+sin(t*8+y),y-h-1,1,2,'#ff7025');
        rect(x-1,y+1,3,1,'#f6912f');
      }
    }
    g.restore();
  }
  let people=[],due=new Set(),busy=new Set(),online=false,followed=-1;
  let nextAt=0,roleNames=[],visiblePeople=[],glowLevel=0;
  let jobNames=new Map();
  // Keep the same place through departure, work and the return journey. The whole
  // city chants from its ten courtyards on the hour, avoiding a stack of 100 sprites.
  const places=new Map();
  function formation(indices){
    const ranks=[0,0];
    for(const index of indices){
      const side=index<50?0:1, rank=ranks[side]++;
      places.set(index,indices.length>36?null:rank);
    }
  }
  function track(index){
    followed=index;
    tracking.hidden=index<0;
    if(index<0)return;
    const state=!online?'Нет связи':busy.has(index)?jobNames.get(index)||'Идёт обряд':
      due.has(index)?'Готовится к обряду':'Ждёт очереди';
    const label=roleNames[index]+' · '+state;
    if(trackingName.textContent!==label){
      trackingName.textContent=label;
      tracking.title=label;
    }
  }
  tracking.onclick=()=>{if(followed>=0)chooseClan(floor(followed/10),followed)};
  function robe(index,x,y,s,walking,casting,pose,clock=t) {
    const houseId=floor(index/10),leader=index%10===0;
    const [a,b,c]=colors[houseId],stone='#0a1023',gold='#ffcb74';
    const skin=['#c88b5e','#edaa69','#af6e56','#ffca92'][index%4];
    const swing=walking?round(1.35*sin(pose)):0;
    const reach=casting?2+round(sin(clock*3+index)):(walking?1:0);
    // Each figure shifts weight on its own slow rhythm; neighbours never hop together.
    const tilt=sin(clock*.19+index*2.7)>.94?1:0;
    g.save();g.translate(round(x),round(y));g.scale(s,s);
    oval(0,0,6,1.6,'#030917a8');
    rect(-3,-2,2,3+swing,stone);rect(1,-2,2,3-swing,stone);
    g.translate(0,-(walking?abs(swing):tilt));
    // Robe and embroidered edge, open sleeves and travelling feet.
    rect(-4,-7,8,6,stone);rect(-5,-4,10,3,stone);
    rect(-3,-8,6,5,a);rect(-4,-5,8,3,b);
    rect(0,-7,3,4,a);rect(0,-5,1,4,c);rect(-2,-7,1,5,b);
    rect(-4,-2,8,1,leader?gold:c);
    rect(-3,-7,6,1,leader?gold:'#c6a16b');
    for(const sign of [-1,1]){
      const k=(sign>0?swing:-swing);
      rect(sign*4-1,-7-reach+k,3,4,stone);
      rect(sign*4,-7-reach+k,1,3,b);
      rect(sign*5,-6-(reach?reach+2:0)+k,1,2,skin);
      if(casting){
        rect(sign*5,-11-reach,1,3,gold);
        rect(sign*5-1,-11-reach,3,1,'#fff9a9');
      }
    }
    rect(-4,-13,8,6,stone);rect(-3,-15,6,3,stone);
    rect(-2,-16,4,1,stone);rect(-3,-13,6,5,a);rect(-2,-14,4,2,b);
    rect(-3,-13,1,4,c);rect(-2,-14,2,1,c);
    rect(-2,-12,5,4,'#151322');rect(-1,-9,3,1,'#362234');
    if((clock+.83*index)%4.5>.12){
      rect(-1,-11,1,1,'#fff3bc');rect(2,-11,1,1,'#fff3bc');
    }
    if(leader){
      rect(-3,-14,7,1,'#f6ba45');
      for(const i of [-3,0,3])rect(i,-16,1,3,'#fbe39a');
      rect(0,-17,1,2,c);
      rect(5,-13,1,13,'#d59340');
      rect(4,-14,3,3,'#ffe595');rect(5,-15,1,5,'#fff9c2');
    } else if(index%3===1||casting) {
      rect(-2,-5,5,2,'#f5d9a0');rect(0,-6,1,3,'#9d642b');
    } else if(index%3===2){
      rect(4,-8,2,4,'#bb7035');rect(4,-8,2,2,'#ffe78e');
      rect(4,-10+tilt,1,2,'#ffaf39');
    }
    g.restore();
  }
  function placeCrowd(){
    visiblePeople=[];
    for(const p of people){
      const z=p.index,preparing=online && due.has(z), working=online && busy.has(z);
      const since=t-p.finished;
      const recent=online && since<6;
      const wake=preparing?clamp(1-(nextAt-t)/21,0,1):0;
      const road=recent?max(0,1-since/6):0;
      const d=working?1:max(wake,road);
      const {scale,group}=p;
      const side=group.side;
      const rank=places.get(z);
      const spot=rank%5;
      const dst=rank==null?p.x:C+side*(27+spot*15);
      const lane=rank==null?p.y:base+12+17*floor(rank/5);
      const walk=d*d*(3-2*d);
      const shift=(online&&d===0&&!p.chief&&z!==followed?sin(t*.84+p.phase)*1.5:0);
      const x=p.x+(dst-p.x)*walk+shift;
      const y=p.y+(lane-p.y)*walk+(rank==null?0:sin(walk*pi)*(side*12+spot*2));
      p.homeX=x;p.homeY=y;
      visiblePeople.push({x,y,scale,z,working,preparing,recent,walking:rank!=null&&d>0&&d<1});
    }
    visiblePeople.sort((a,b)=>Number(a.z===followed)-Number(b.z===followed)||a.y-b.y);
  }
  function crowd(){
    for(const {x,y,scale,z,working,preparing,recent,walking} of visiblePeople){
      if (working||recent||preparing||hover===z||followed===z) {
        const shade=working||recent?'#ffc75f':preparing?'#7cfbed':'#fff6cc';
        bloom(x,y-7,17*scale,shade,working?.34:.18);
        oval(x,y,8*scale,2*scale,null,shade,.9);
        if(working)marker(x,y-27*scale,scale,t+z);
        else if(preparing||hover===z||followed===z)
          star(x,y-21*scale+sin(t*2+z),3.2*scale,shade);
      }
      robe(z,x,y,scale,walking,working||(recent&&t-people[z].finished<.9)||(preparing&&due.size>36),t*9+z);
      if(followed===z) {
        const h=y-28*scale;
        poly([[x-3,h-2],[x+3,h-2],[x,h+2]],'#fff7cf','#513526',.65);
      }
    }
  }
  // A plain gold lozenge on a short stem: one busy figure, one marker, no particles.
  function marker(x,y,s,clock){
    const lift=round(sin(clock*1.6));
    g.save();g.globalCompositeOperation='lighter';
    bloom(x,y+lift,9*s,'#ffbe4a',.5);
    g.restore();
    segment(x,y+7*s+lift,x,y+3*s+lift,'#ffe2a0',max(1,s));
    const w=4.2*s,h=5.4*s;
    poly([[x,y-h+lift],[x+w,y+lift],[x,y+h+lift],[x-w,y+lift]],'#ffcb52','#fff1c4',max(.7,.7*s));
    rect(x,y-1+lift,1,2,'#fffbe6');
  }
  // One small light runs from each busy figure to the crystal, staggered per figure.
  function motes(){
    const workers=visiblePeople.filter(p=>p.working);
    if(!workers.length)return;
    const stride=max(1,Math.ceil(workers.length/36));
    g.save();g.globalCompositeOperation='lighter';
    workers.forEach((p,i)=>{
      if(i%stride)return;
      const u=((t+p.z*.613)%2.6)/2.2;
      if(u<0||u>=1)return;
      const x0=p.x,y0=p.y-9*p.scale,arc=(p.x<C?-1:1)*26;
      const at=v=>[x0+(C-x0)*v+sin(v*pi)*arc,y0+(O-y0)*v-34*sin(v*pi)];
      const [x,y]=at(u),[tx,ty]=at(max(0,u-.09));
      const a=sin(u*pi);
      segment(tx,ty,x,y,'#ffd77a',max(.8,.9*p.scale));
      bloom(x,y,7,'#ffb43c',.75*a);
      rect(x,y,1,1,'#fffbe2');
    });
    g.restore();
  }
  function sparks(){
    g.save();g.globalCompositeOperation='lighter';
    // The number of flecks reflects local swarm size. These are not extra rites.
    const n=population>0?min(110,round(8+sqrt(population)*2.2)):0;
    for(let i=0;i<n;i++){
      const [a,b,c,s,d]=embers[i], u=(b+t*(.027+.053*c))%1;
      const startX=(a-.5)*min(W,700);
      const x=C+startX*(1-u**1.4)+sin(t*(.5+c)+a*51+u*5)*sin(u*pi)*42;
      const y=H-(H-O)*u+sin(t*c+s*3)*9;
      g.globalAlpha=min(1,(.3+sin(c*213+t*1.34)*.18+glowLevel*.2)*sin(u*pi));
      const col=i%4===0?'#57eff6':'#ffd469';
      rect(x,y,1,i%5?1:2,col);
      if(d>.94)star(x,y,1.6+sin(s*6+t),col);
    }
    g.globalAlpha=1;
    for (const item of beams){
      const v=(t-item.born)/3.5;
      if (v>1||v<0) continue;
      const x0=item.x,y0=item.y,scale=item.strength;
      const col=item.finance?'#ffc544':'#63dbf1';
      const points=[];
      const r=clamp(v*1.42,0,1);
      for(let j=0;j<16;j++){
        const u=max(0,r-j*.012);
        const x=x0+(C-x0)*u+sin(u*pi)*item.arc;
        const y=y0+(O-y0)*u-50*sin(u*pi);
        points.push([x,y]);
      }
      g.globalAlpha=(1-v)*scale;
      poly(points,null,col,1.1);
      const [x,y]=points[0];
      bloom(x,y,9,col,.8);
      star(x,y,3.2,'#ffffd8');
      rect(x,y,1,1,'#ffffff');
    }
    g.restore();
    beams=beams.filter(e=>t-e.born<3.6);
    glowLevel*=.957;
  }
  function render(){
    if(!W||!H)return;
    placeCrowd();
    if(followed>=0&&people[followed]){
      const p=people[followed];
      offsetX=(C-p.homeX)*zoom;offsetY=(H/2-p.homeY+9*p.scale)*zoom;
      clampCamera();
    }
    g=ctx;
    g.save();g.translate(C+offsetX,H/2+offsetY);g.scale(zoom,zoom);g.translate(-C,-H/2);
    g.drawImage(world,0,0);
    for(const [x,y,phase,s] of stars){
      const v=sin(t*(.4+s)+phase*4);
      g.globalAlpha=.54+v*.41;
      if(s>.93)star(x,y,1.8+v,'#ffe6b0');
      else rect(x,y,1,1,'#e8f8ff');
    }
    g.globalAlpha=1;
    const streak=(t+5)%15;
    if(streak<1.6){
      const x=C*.38+streak*83, y=O*.18+streak*36;
      g.globalAlpha=sin(streak*pi/1.6);
      segment(x-31,y-13,x,y,'#adbfff94');star(x,y,2.6,'#f2e6ce');g.globalAlpha=1;
    }
    g.drawImage(stones,0,0);
    firelight();halo();crowd();motes();sparks();
    g.restore();
  }
  function run(ms){
    handle=null;
    if(paused||!sees||document.hidden)return;
    if(ms-last>=1000/30-1) {
      t+=min(.09,(ms-last)/1000);
      last=ms;render();
    }
    handle=requestAnimationFrame(run);
  }
  function resume(){
    if(handle)cancelAnimationFrame(handle);
    handle=null;
    if(!paused&&sees&&!document.hidden){last=performance.now();handle=requestAnimationFrame(run)}
  }
  function clampCamera(){
    offsetX=clamp(offsetX,-C*(zoom-1),C*(zoom-1));
    offsetY=clamp(offsetY,-H/2*(zoom-1),H/2*(zoom-1));
  }
  function focus(x,y,z) {
    zoom=clamp(z,1,5);offsetX=(C-x)*zoom;offsetY=(H/2-y)*zoom;
    clampCamera();
    frame.classList.toggle('close',zoom>1);
    document.getElementById('zoom-reset').textContent=round(100*zoom)+'%';
    document.getElementById('zoom-in').disabled=zoom>=5;
    document.getElementById('zoom-out').disabled=zoom<=1;
    tip.hidden=true;hover=-1;
    render();
  }
  function adjust(k){
    if(!k||zoom*k<=1){track(-1);focus(C,H/2,1)}
    else focus(C-offsetX/zoom,H/2-offsetY/zoom,zoom*k);
  }
  document.getElementById('zoom-in').onclick=()=>adjust(1.5);
  document.getElementById('zoom-out').onclick=()=>adjust(1/1.5);
  document.getElementById('zoom-reset').onclick=()=>adjust(0);
  function locate(e){
    const b=canvas.getBoundingClientRect();
    return {x:C+((e.clientX-b.left)*W/b.width-C-offsetX)/zoom,
            y:H/2+((e.clientY-b.top)*H/b.height-H/2-offsetY)/zoom};
  }
  // A figure is an ellipse the size of its sprite (feet to headdress, sleeves included),
  // widened by a few CSS pixels, more on touch. Positions are refreshed at the moment of the hit.
  function hit(e){
    const {x,y}=locate(e);
    placeCrowd();
    const pad=(e&&e.pointerType==='touch'?8:2)/(ratio*zoom);
    // Reserve the central roof, even when a touch halo from the next row extends over it.
    for(const group of groups){
      const k=group.scale;
      if(abs(x-group.x)<=12*k&&y>=group.y-45*k&&y<=group.y-23*k)return {group};
    }
    let best=Infinity,person=-1;
    for(const p of visiblePeople){
      const rx=6*p.scale+pad,ry=10*p.scale+pad;
      const dx=(x-p.x)/rx,dy=(y-p.y+8*p.scale)/ry;
      const d=dx*dx+dy*dy;
      if(d<best&&d<=1){best=d;person=p.z}
    }
    if(person!==-1&&roleNames[person])return {person};
    for(const group of groups.slice().reverse()){
      const k=group.scale,dx=abs(x-group.x);
      if(dx<31*k+pad&&y>group.y-64*k-pad&&y<group.y+14*k+pad&&(y>group.y-44*k||dx<23*k+pad))
        return {group};
    }
    if(Math.hypot(x-C,y-O)<=R*1.05+pad)return {crystal:true};
    if(abs(x-C)<46+pad&&y>base-18-pad&&y<base+9+pad)return {crystal:true,plaza:true};
    return {};
  }
  function hoverOn(e){
    if(e.pointerType==='touch')return;
    const {person,group,crystal}=hit(e);
    hover=person??-1;
    canvas.style.cursor=hover>=0||group||crystal?'pointer':zoom>1?'grab':'';
    if(hover<0&&!group&&!crystal){tip.hidden=true;return}
    tip.textContent=group?labelClan(group.id):hover>=0?roleNames[person]:'Кристалл · текущая волна';
    tip.hidden=!tip.textContent;
    const b=frame.getBoundingClientRect();
    tip.style.maxWidth=Math.max(100,b.width-20)+'px';
    tip.style.left=clamp(e.clientX-b.left,tip.offsetWidth/2+6,b.width-tip.offsetWidth/2-6)+'px';
    tip.style.top=max(tip.offsetHeight+4,e.clientY-b.top-16)+'px';
  }
  let pendingHit=null,start=null,lastType='mouse',clickTimer=null;
  const emit=name=>window.dispatchEvent(new CustomEvent(name));
  canvas.addEventListener('pointerdown',e=>{
    if(!e.isPrimary||e.button!==0)return;
    pendingHit=null;
    lastType=e.pointerType||'mouse';
    start={x:e.clientX,y:e.clientY,offsetX,offsetY,moved:false,id:e.pointerId};
    if (zoom>1)canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove',e=>{
    if(!start){hoverOn(e);return}
    if(start.id!==e.pointerId)return;
    const x=e.clientX-start.x,y=e.clientY-start.y;
    if(Math.hypot(x,y)<5&&!start.moved)return;
    start.moved=true;
    if(zoom<=1)return;
    track(-1);tip.hidden=true;hover=-1;
    frame.classList.add('moving');
    offsetX=start.offsetX+x/ratio;offsetY=start.offsetY+y/ratio;
    clampCamera();if(paused)render();
  });
  function cancel(){start=null;tip.hidden=true;hover=-1;frame.classList.remove('moving')}
  canvas.addEventListener('pointercancel',cancel);
  canvas.addEventListener('lostpointercapture',cancel);
  canvas.addEventListener('pointerleave',()=>{if(!start||zoom===1)cancel()});
  canvas.addEventListener('pointerup',e=>{
    if(!start||e.pointerId!==start.id)return;
    const tap=!start.moved;
    cancel();
    if(!tap)return;
    pendingHit=hit(e);
  });
  // WebKit dispatches a synthetic click after touch pointerup. Wait for this
  // same click before showing a dialog or it could activate the first row.
  canvas.addEventListener('click',()=>{
    if(!pendingHit)return;
    const {person,group,crystal}=pendingHit;
    pendingHit=null;
    clearTimeout(clickTimer);clickTimer=null;
    if(person!=null)chooseClan(floor(person/10),person);
    else if(group)chooseClan(group.id);
    else if(crystal)emit('hram:crystal');
    // A single click or tap on empty ground never zooms. For a mouse it is held back
    // briefly so the second click of a double click is not reported as an empty click.
    else if(lastType==='mouse')clickTimer=setTimeout(()=>{clickTimer=null;emit('hram:empty')},260);
    else emit('hram:empty');
  });
  canvas.addEventListener('dblclick',e=>{
    if(lastType!=='mouse')return;
    clearTimeout(clickTimer);clickTimer=null;
    const {person,group,crystal}=hit(e);
    if(person!=null||group||crystal)return;
    const {x,y}=locate(e);
    if(zoom===1)focus(x,y,1.6);else adjust(0);
  });
  function follow(index){
    const p=people[index]; if(!p)return;
    track(index);focus(p.homeX,p.homeY-10,compact?3:2.5);
  }
  function portrait(element,index){
    const context=element.getContext('2d');
    if(!context)return;
    const prev=g;g=context;
    element.width=36;element.height=40;
    g.imageSmoothingEnabled=false;
    bloom(18,20,18,colors[floor(index/10)][1],.5);
    robe(index,18,35,1.78,false,busy.has(index),0,0);
    g=prev;
  }
  function ring(index,finance=false,all=false){
    const p=people[index];
    if(!p||paused||!sees||document.hidden)return;
    const x=p.homeX||p.x,y=p.homeY||p.y;
    p.finished=t;
    if(!all||index%10===0) beams.push({x,y:y-9,arc:range(-34,34),born:t,finance,strength:all?.47:1});
    if(beams.length>35)beams.shift();
  }
  function showActivity(data,names,connected,now){
    roleNames=names;
    online=connected;
    busy=new Set((data?.jobs||[]).map(job=>job.index));
    jobNames=new Map((data?.jobs||[]).map(job=>[job.index,job.rite]));
    due=new Set(data?.upcoming||[]);
    if(due.size)formation([...due]);
    if(busy.size&&[...busy].some(i=>!places.has(i)))formation([...busy]);
    nextAt=t+max(0,((data?.at||0)-now)/1000);
    if(!online){busy.clear();due.clear();beams=[];places.clear()}
    if(followed>=0)track(followed);
  }
  // Screen points for tests, in CSS pixels from the canvas top-left, zoom and pan included.
  function targets(){
    if(!W||!H)return {crystal:null,people:[],houses:[]};
    const b=canvas.getBoundingClientRect(),sx=b.width/W,sy=b.height/H;
    const at=(x,y)=>({x:((x-C-offsetX)/zoom+C)*sx,y:((y-H/2-offsetY)/zoom+H/2)*sy});
    placeCrowd();
    return {
      crystal:at(C,O),
      people:visiblePeople.map(p=>Object.assign(at(p.x,p.y-8*p.scale),{index:p.z})),
      houses:groups.map(h=>Object.assign(at(h.x,h.y-32*h.scale),{index:h.id}))
    };
  }
  setup();adjust(0);
  if ('ResizeObserver'in window) new ResizeObserver(setup).observe(frame);
  else window.addEventListener('resize',setup);
  if('IntersectionObserver'in window)new IntersectionObserver(entries=>{
    sees=entries[0].isIntersecting;
    if(!sees)beams=[];
    resume();
  }).observe(frame);
  document.addEventListener('visibilitychange',resume);
  resume();
  return {portrait,follow,showActivity,targets,
    pause(value){paused=value;resume()},
    completed(index,money){ring(index,money)},
    resonance(){shining=t;people.forEach(p=>ring(p.index,true,true))},
    activity(count,lit){population=count;glowLevel=lit||0},
    rhythm(x){breath=x},
    resize:setup,
  };
}
