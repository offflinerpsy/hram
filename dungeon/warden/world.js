// Warden pilot: hand-drawn pixel world. This module owns no timers, network,
// input listeners, persistent data, or policy. The host supplies the clock (ms)
// and the selected bot's status. Moving to an NPC never issues an order.
function createDungeonWorld(canvas,{interact,near,state}={}){
 const c=canvas.getContext("2d"),W=384,H=224,S=16;
 canvas.width=W;canvas.height=H;
 c.imageSmoothingEnabled=false;
 const npc={guard:[14,9,"Нокс","Nox","#ffa965"],chief:[5,3,"Иво","Ivo","#f6c86c"],trainer:[5,13,"Ада","Ada","#6ee5bc"],cell:[21,3,"Камера","Cell","#90d5ff"],quarantine:[21,13,"Карцер","Isolation","#fa8182"],exit:[13,15,"Выход","Exit","#fff5cb"]};
 const items=Object.entries(npc),key=(x,y)=>y*27+x,objects=new Map(items.map(([id,[x,y]])=>[key(x,y),id]));
 const props=new Map();
 for(let x of [2,3,7,8,18,19,23,24])for(let y of [2,14])props.set(key(x,y),x<10?(y===2?"book":"lab"):"gate");
 // Four wings around a cross-shaped hall. Occupied tiles, props and stone
 // share collision rules for both direct keys and tap-to-walk.
 const room=(x,y)=>x>=10&&x<=16||y>=6&&y<=11?"hall":x<10?y<6?"duty":"lab":y<6?"cells":"quarantine";
 const wall=(x,y)=>x<=0||y<=0||x>=26||y>=16||((x===10||x===16)&&![4,7,8,9,10,13].includes(y))||((y===6||y===11)&&(x<10||x>16)&&x!==5&&x!==21);
 const free=(x,y)=>!wall(x,y)&&!props.has(key(x,y))&&!objects.has(key(x,y));
 let x=13,y=9,camX=0,camY=0,path=[],due=0,side=0,active="",place="",feet=0,labels=[],lastFrame=0;
 const adjacent=(u,v)=>Math.abs(u-x)+Math.abs(v-y)===1;
 function sync(){
  camX=Math.max(0,Math.min(27*S-W,x*S+8-W/2));camY=Math.max(0,Math.min(17*S-H,y*S+8-H/2));
  const a=items.find(([,p])=>adjacent(...p))?.[0]||"",r=room(x,y);
  if(a!==active||r!==place){active=a;place=r;near?.(a,r)}
 }
 function walk(u,v){if(!free(u,v)||!adjacent(u,v))return false;side=u-x;x=u;y=v;feet^=1;sync();return true}
 function step(dx,dy){path=[];return Number.isInteger(dx)&&Number.isInteger(dy)&&walk(x+dx,y+dy)}
 function use(){path=[];if(!active)return false;interact?.(active);return true}
 function tap(clientX,clientY){
  const r=canvas.getBoundingClientRect();if(!r.width||!r.height)return false;
  const px=(clientX-r.left)*W/r.width+camX,py=(clientY-r.top)*H/r.height+camY;
  const badge=labels.find(([a,b,w])=>Math.abs(a-px)<=w&&py>=b-10&&py<b+3);
  const u=badge?badge[3]:Math.floor(px/S),v=badge?badge[4]:Math.floor(py/S);
  path=[];if(!Number.isFinite(u+v)||wall(u,v))return false;
  const id=objects.get(key(u,v));
  if(id&&adjacent(u,v)){interact?.(id);return true}
  if(u===x&&v===y)return use();
  if(!id&&!free(u,v))return false;
  // Flood only reachable floor. For a stationary actor stop one step short.
  const q=[[x,y,[]]],seen=new Set([key(x,y)]);
  for(let [a,b,p] of q){
   if(Math.abs(a-u)+Math.abs(b-v)===(id?1:0)){path=p;due=lastFrame+128;return walk(...path.shift())}
   for(const [i,j] of [[a+1,b],[a-1,b],[a,b+1],[a,b-1]])if(free(i,j)&&!seen.has(key(i,j))){seen.add(key(i,j));q.push([i,j,[...p,[i,j]]])}
  }
  return false
 }
 const ink="#091120",gold="#ffd27a",pale="#ffefcf",box=(a,b,w,h,t)=>{c.fillStyle=t;c.fillRect(a,b,w,h)};
 function draw(t=0){
  lastFrame=t;
  if(path.length&&t>=due){walk(...path.shift());due=t+128}
  const {en,isolation,released,paused}=state?.()||{},f=paused?0:Math.floor(t/220);
  labels=[];
  c.save();c.translate(-camX,-camY);box(0,0,432,272,ink);
  for(let j=0;j<17;j++)for(let i=0;i<27;i++){
   const a=i*16,b=j*16,m=(i*29+j*47)%11,h=room(i,j);
   if(wall(i,j)){
    for(let k=0;k<2;k++){box(a,b+k*7,15,6,["#465878","#354969","#3e5370"][(m+k)%3]);box(a+1,b+k*7,12,1,"#7087a4");box(a+3+7*k,b+k*7,1,6,"#253353")}
    if(!wall(i,j+1))box(a,b+13,16,3,"#17253b");
    if((i===10||i===16)&&[2,14].includes(j)){
     box(a+2,b,12,15,ink);box(a+3,b+1,10,13,"#8b3445");box(a+7,b+3,2,8,gold);box(a+5,b+5,6,2,gold);box(a+1,b,14,2,gold)
    }
    continue
   }
   box(a,b,16,16,{hall:"#273850",duty:"#4c3945",cells:"#253349",lab:"#203f45",quarantine:"#3b2d40"}[h]);
   box(a,b,16,1,"#111a30");box(a,b,1,16,"#111a30");box(a+1,b+1,12,1,"#ffffff15");box(a+1+m,b+4+m%7,3,2,"#090e1e44");
   if(wall(i,j-1))box(a,b,16,5,"#05081766");
   if((i===10||i===16)&&(j===4||j===13)||[5,21].includes(i)&&[6,11].includes(j)){
    box(a,b,16,16,"#664638");for(let l=0;l<16;l+=4)box(a+l,b,2,16,"#9d6a45");box(a,b,16,2,gold);box(a,b+14,16,2,gold)
   }
   if(j===8||j===9){box(a,b,16,16,"#713449");box(a,b+(j===8?1:13),16,2,"#bf8757");box(a+3,b+(j===8?3:12),9,1,"#b35252");box(a+6,b+(j===8?12:0),4,4,"#ba6657");box(a+4,b+(j===8?14:0),8,2,"#d2865a")}
   const prop=props.get(key(i,j));
   if(prop){
    box(a,b,16,16,ink);box(a,b,16,2,"#71849d");
    if(prop==="lab"){
     box(a+1,b+2,14,8,"#16575a");box(a+2,b+3,10,1,"#7ff0cc");box(a+2,b+5,7,1,"#7ff0cc");box(a+2,b+7,3+(f+i)%6,1,"#ffa365");
     box(a,b+11,16,3,"#67829c");box(a+3,b+12,9,1,"#253349")
    }else{
     for(let l=0;l<4;l++){box(a+1+l*4,b+3,2,11,prop==="gate"?"#667b9e":["#ae5254",gold,"#7c98bf","#51a494"][l]);box(a+2+l*4,b+4,1,7,"#fff5cb44")}
     box(a,b+11,16,2,"#29364e");box(a+5,b+10,5,3,prop==="gate"?"#a57950":"#81493f")
    }
   }
  }
  // Brass inlay and compass star in the axial corridor: both are walkable.
  for(let k=-14;k<=14;k++){
   const n=14-Math.abs(k);box(216-n,72+k,2*n+1,1,"#604557");box(216-n,72+k,2,1,"#cf985c");box(215+n,72+k,2,1,"#cf985c");
   if(n>5)box(222-n,72+k,2*n-11,1,"#293a57")
  }
  box(215,64,3,17,gold);box(209,69,15,3,gold);box(215,69,3,3,pale);
  for(let k of [194,236]){box(k,71,3,3,gold);box(k+1,69,1,7,gold)}
  // Low moss and vines on the foot of the corridor walls.
  for(let i of [2,7,18,23])for(let j of [6,11]){
   const a=i*16,b=j*16;for(let k=0;k<4;k++){const len=4+(i*j+k*7)%11;
    box(a+3*k,b,1,len,"#245149");box(a+3*k-1,b+len-2,3,3,k%2?"#4f8d72":"#356b65")
   }
  }
  for(let i of [1,9,17,25])for(let j of [6,11]){
   const a=i*16+8,b=j*16+6,o=(i+j+f)%3;
   box(a-17,b-17,34,34,"#ff9e4210");box(a-10,b-10,20,20,"#ff9e4220");box(a-2,b,4,8,ink);box(a-4,b-1,8,2,gold);box(a-3,b-7+o,6,6,"#fe7d39");box(a-1,b-9+o,2,7,pale)
  }
  function bot(a,b,color,role=""){
   const me=role==="player";
   const d=me?feet:0,blink=!me&&(f+a)%17===0;
   box(a-7,b+5,14,3,"#070c1988");box(a-5,b+4+d,3,3,color);box(a+2,b+5-d,3,3,color);
   box(a-6,b-2,12,7,ink);box(a-5,b-1,10,5,me?"#cb5551":color);box(a-1,b,2,3,pale);
   box(a-7,b-11,14,11,ink);box(a-6,b-10,12,8,color);box(a-5,b-8,10,5,"#1a2941");
   for(let l of [-3,1])box(a+l+(me?side:0),b-7,2,blink?1:3,pale);
   if(me){box(a-6,b-13,12,3,gold);for(let l of [-6,-1,4])box(a+l,b-16,2,4,gold)}
   if(role==="chief"||role==="guard"){
    box(a-6,b-13,12,3,ink);box(a-5,b-13,10,3,role==="guard"?"#7f4752":"#973f4e");box(a-7,b-11,14,2,color);
    box(a-1,b-13,3,3,pale);box(a-5,b+2,10,2,ink);box(a-2,b+2,4,2,gold)
   }
   if(role==="trainer"){
    box(a-7,b-1,4,6,pale);box(a+3,b-1,4,6,pale);box(a-1,b-14,2,4,ink);box(a-2,b-15,4,3,color)
   }
  }
  for(const [id,[u,v,ru,eng,col]] of items){
   const a=u*16+8,b=v*16+8,on=id===active;
   if(on){box(a-9,b-10,18,19,col);box(a-8,b-9,16,17,ink)}
   if(id==="exit"){for(let i=0;i<4;i++)box(a-8+i,b-7+i*4,16-i*2,3,i%2?"#91a8c0":"#55668a")}
   else if(id==="cell"||id==="quarantine"){
    box(a-8,b-9,16,17,ink);if(!released&&!!isolation===(id==="quarantine"))bot(a,b,col);
    for(let i=-7;i<=7;i+=7)box(a+i,b-9,1,17,"#899bbf");box(a-8,b-10,16,2,col)
   }else bot(a,b,col,id);
  }
  bot(x*16+8,y*16+8,gold,"player");
  for(const [id,[u,v,ru,eng,col]] of items){
   const a=u*16+8,b=v*16+8,on=id===active,label=(on?"◆ ":"")+(en?eng:ru);
   c.font="bold 10px monospace";c.textAlign="center";
   const w=Math.ceil((c.measureText?.(label)?.width??label.length*6)/2)+3;
   let y0=b-19;
   const overlaps=n=>Math.abs(x*16+8-a)<w+7&&n+3>y*16-8&&n-10<y*16+16;
   if((overlaps(y0)||y0-10<camY)&&!overlaps(b+20)&&b+23<camY+H)y0=b+20;
   if(y0-10<camY||overlaps(y0))y0=b-36;
   if(y0-10<camY||y0+3>camY+H)continue;
   labels.push([a,y0,w,u,v]);
   box(a-w,y0-10,w*2,13,on?col:ink);c.fillStyle=on?ink:col;c.fillText(label,a,y0)
  }
  if(path.length){for(const [i,j] of path)box(i*16+7,j*16+7,2,2,"#ffe4bc99");const [u,v]=path.at(-1);box(u*16+5,v*16+5,6,6,pale)}
  c.restore()
 }
 const position=()=>({x,y,room:place,id:active,moving:!!path.length});
 function reset(){path=[];labels=[];x=13;y=9;side=feet=0;place="";sync()}
 sync();return {step,use,draw,tap,reset,position}
}
