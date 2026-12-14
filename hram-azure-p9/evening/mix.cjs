// Field of five tones. A one-minute, stereo rendering of one day of events.
'use strict';
const fs=require('node:fs'), {createHash}=require('node:crypto');
const [source,dest]=process.argv.slice(2), data=JSON.parse(fs.readFileSync(source,'utf8'));
const sr=44100,N=sr*60,tau=2*Math.PI;
const L=new Float32Array(N),R=new Float32Array(N);
let state=parseInt(data.digest.slice(0,8),16)>>>0;
function random(){state^=state<<13;state^=state>>>17;state^=state<<5;return(state>>>0)/4294967296}
const S=Math.sin,E=Math.exp,pi=Math.PI;
function voice(start,hz,len,amp,attack,pan,kind=0){
 let n=Math.min(Math.round(sr*len),N-Math.round(start*sr)),a=Math.round(start*sr),p=random()*tau,lat=random()*tau;
 const l=Math.cos((pan+1)*pi/4),r=Math.sin((pan+1)*pi/4),f=tau*hz;
 for(let i=0;i<n;i++){
  const x=i/sr,k=x/len,angle=f*x+p,mod=.08*S(2.5*x+lat);
  let y;
  if(kind===1){
   const g=(1-E(-x/attack))*(1-k)**2*E(-1.6*k);
   y=amp*g*(S(angle+mod)+.22*E(-1.3*x)*S(2.002*angle)+.05*E(-2*x)*S(3.002*angle));
  }else{
   const g=S(pi*k)**2;
   y=amp*g*(.68*S(angle+mod)+.28*S(1.0021*angle+lat)+.08*S(2*angle+.2*S(x)));
  }
  L[a+i]+=l*y;R[a+i]+=r*y;
 }
}
const deg=[293.6648,329.6276,369.9944,440,493.8833]; // D E F# A B
const pads=[[146.8324,220,329.6276],[123.4708,184.9972,293.6648],[110,164.8138,246.9417],[146.8324,220,369.9944]];
for(let j=0;j<7;j++){
 let ch=pads[[0,1,2,0,1,2,0][j]];
 ch.forEach((f,i)=>voice(j*7.1+.21*i,f,16+.5*i,[.22,.12,.073][i],1,[-.1,.28,-.38][i]));
}
let bins=data.bins;
for(let j=0;j<bins.length;j++){
 const b=bins[j],v=parseInt(b.hash.slice(0,8),16)>>>0,off=b.best;
 const t=1.9+j*2.03+.010*j*j+(v%230)/1000;
 let n=deg[off]*(j%7===6&&off<2?2:1);
 if(j>=bins.length-2)n=j===bins.length-1?293.6648:220;
 voice(t,n,6.9+(v%12)*.16,.135+.092*b.read,.115+(v%5)*.022,(random()-.5)*.84,1);
 if(j%3===1&&j<bins.length-2){
  voice(t+1.1,deg[(off+2+(v%2))%5],6.5,.078,.27,-.22,1)
 }
}
// Slowly moving, band-limited noise and diffuse stereo tails.
let dl=0,dr=0,ll=0,rr=0,peak=0;
for(let i=0;i<N;i++){
 const t=i/sr,A=.028*(.70+.23*S(.61*t)+.07*S(1.07*t+.19));
 dl+=.047*(2*random()-1-dl);dr+=.047*(2*random()-1-dr);
 ll+=.008*(dl-ll);rr+=.008*(dr-rr);
 L[i]+=A*(dl-ll);R[i]+=A*(dr-rr);
 if(i>18767){L[i]+=.125*R[i-13999]+.069*L[i-18611];R[i]+=.119*L[i-15749]+.070*R[i-18767]}
 const fade=S(pi/2*Math.min(1,t/4.2,(N-1-i)/sr/8.2))**2;
 L[i]*=fade;R[i]*=fade;
 peak=Math.max(peak,Math.abs(L[i]),Math.abs(R[i]));
}
if(!Number.isFinite(peak)||peak<.005)throw Error('invalid mix');
let buf=Buffer.alloc(N*4);
for(let i=0;i<N;i++){
 buf.writeInt16LE(Math.round(L[i]*7150/peak),4*i);
 buf.writeInt16LE(Math.round(R[i]*7150/peak),4*i+2);
}
fs.writeFileSync(dest,buf,{mode:0o600});
