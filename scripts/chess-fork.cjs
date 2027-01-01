// Offline Clipverse precomposition for a reviewed chess fork and mating reply.
// Feed the resulting vertical source to the normal editor for trims, audio and captions.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const {spawn}=require('node:child_process');
const {pipeline}=require('node:stream/promises');
const {createCanvas,ImageData}=require('@napi-rs/canvas');
const clamp=t=>Math.max(0,Math.min(1,t));
const ease=t=>clamp(t)**2*(3-2*clamp(t));
const pulse=(t,a,b,r=.14)=>ease((t-a)/r)*ease((b-t)/r);
function cutClock(cuts,t){return cuts.reduce((s,[a,b])=>s+Math.max(0,Math.min(t,b)-a),0)}
function square(name){
 if(!/^[a-h][1-8]$/.test(name))throw Error('Invalid square');
 return [104-name.charCodeAt(0),Number(name[1])-1].map(n=>(n+.5)*135);
}
function validate(p){
 for(const [w,h,x,y] of [p.board,p.face]){
  if(![x,y,w,h].every(n=>Number.isSafeInteger(n)&&n>=0&&n%2===0)||w<128||h<128||x+w>1920||y+h>1080)throw Error('Check 1080p crop');
 }
 if(p.mouthTrack!==undefined){
  const [w,h]=p.face;
  if(!Array.isArray(p.mouthTrack)||!p.mouthTrack.length||p.mouthTrack.some((key,i)=>
   !Array.isArray(key)||key.length!==3||!key.every(Number.isFinite)||
   (i>0&&key[0]<=p.mouthTrack[i-1][0])||key[1]<0||key[1]>=w||key[2]<0||key[2]>=h))
   throw Error('Check face keyframes');
  if(!Number.isFinite(p.mouthStrength)||p.mouthStrength<0||p.mouthStrength>1)throw Error('Check face strength');
 }
 const {cuts,turn,take,escape,mate}=p;
 if(!cuts.length||cuts.some(([a,b],i)=>!Number.isFinite(a)||!Number.isFinite(b)||a<0||b<=a||i&&a<cuts[i-1][1])||cuts.at(-1)[1]-cuts[0][0]>120)throw Error('Check cut order or length');
 if(!(turn<take&&take<escape&&escape<mate)||![turn,take,escape,mate].every(t=>cuts.some(([a,b])=>a<=t&&t<b)))throw Error('Missing move');
 [p.knight,...p.targets,p.check,p.king,p.finish].forEach(square);
}
// Coordinates are in the unscaled face crop, before any camera zoom.
function mouthAt(keys,t){
 const i=keys.findIndex(k=>k[0]>=t);
 if(i<=0)return keys[i===0?0:keys.length-1].slice(1);
 const [s,x,y]=keys[i-1],[end,u,v]=keys[i];
 const f=(t-s)/(end-s);
 return [x+(u-x)*f,y+(v-y)*f];
}
// Remap the lower half of a live camera crop. Blend back to the untouched
// frame at the oval edge, so neither the split nor the chessboard moves.
function bulge(src,dst,w,h,amount,cx,cy,wide=false){
 dst.set(src);
 if(amount<.01)return;
 const rx=w*(wide ? .505:.41),ry=h*(wide ? .51:.55);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const dx=x-cx,dy=y-cy,d=1-(dx/rx)**2-(dy/ry)**2;
  if(d<=0||x===w-1||y===h-1)continue;
  const k=amount*d*d,xx=x-dx*k*(wide ? .88 : .63),yy=y-dy*k*(wide ? .54 : .37);
  const i=Math.floor(xx),j=Math.floor(yy),fx=xx-i,fy=yy-j;
  const a=4*(i+w*j),b=a+w*4,o=4*(x+y*w);
  for(let n=0;n<3;n++)dst[o+n]=((1-fx)*src[a+n]+fx*src[a+n+4])*(1-fy)+((1-fx)*src[b+n]+fx*src[b+n+4])*fy;
 }
}
function painter(p){
 const [bw,bh]=p.board,[fw,fh]=p.face;
 const out=createCanvas(1080,1920),ctx=out.getContext('2d');
 const board=createCanvas(bw,bh),cam=createCanvas(fw,fh);
 const raw=Buffer.allocUnsafe(fw*fh*4);
 const pixels=new ImageData(fw,fh),grid=new ImageData(bw,bh);
 const red='#ff3048',teal='#00ccaf';
 const {turn,take,escape,mate}=p;
 const line=(from,to,color,progress)=>{
  const [x,y]=square(from),[u,v]=square(to),a=Math.atan2(v-y,u-x);
  ctx.save();ctx.translate(x,y);ctx.rotate(a);
  const end=(Math.hypot(u-x,v-y)-50)*progress;
  ctx.fillStyle=color;ctx.beginPath();
  ctx.moveTo(0,-8);ctx.lineTo(end-27,-8);ctx.lineTo(end-27,-23);ctx.lineTo(end,0);ctx.lineTo(end-27,23);ctx.lineTo(end-27,8);ctx.lineTo(0,8);ctx.fill();ctx.restore();
 };
 function badge(name,text,color,alpha){
  const [x,y]=square(name);
  ctx.save();ctx.globalAlpha=clamp(alpha);
  ctx.translate(x+53,y-54);ctx.scale(alpha,alpha);
  ctx.fillStyle=color;ctx.strokeStyle='white';ctx.lineWidth=4;
  ctx.beginPath();ctx.arc(0,0,39,0,2*Math.PI);ctx.fill();ctx.stroke();
  ctx.textAlign='center';ctx.fillStyle='#fff';ctx.font='bold 49px Arial';ctx.fillText(text,0,17);ctx.restore();
 }
 function timer(t){
  const left=cutClock(p.cuts,take)-cutClock(p.cuts,t);
  if(left<-.23)return;
  ctx.save();ctx.translate(843,194);
  ctx.fillStyle=left<=0?'#d11732':'#101014f2';
  ctx.beginPath();ctx.roundRect(-169,-57,338,114,19);ctx.fill();
  ctx.fillStyle=left<0?'#fff':left<3?'#ff6171':'#fff';ctx.textAlign='center';
  ctx.font='bold 32px Arial';ctx.fillText('BLUNDER IN',0,-20);
  ctx.font='bold 59px Consolas';ctx.fillStyle='white';ctx.fillText('00:'+Math.max(0,left).toFixed(2).padStart(5,'0'),0,37);ctx.restore();
 }
 return function draw(bytes,t){
  const row=4*Math.max(bw,fw);
  for(let j=0;j<bh;j++)grid.data.set(bytes.subarray(j*row,j*row+bw*4),4*bw*j);
  board.getContext('2d').putImageData(grid,0,0);
  for(let j=0;j<fh;j++)bytes.copy(raw,4*fw*j,(bh+j)*row,(bh+j)*row+fw*4);
  if(p.mouthTrack){
   const [x,y]=mouthAt(p.mouthTrack,t);
   bulge(raw,pixels.data,fw,fh,p.mouthStrength,x,y,true);
  }else{
   const fx=pulse(t,turn-3.25,turn+.3,.38)*.7+pulse(t,take-.05,mate+1.6,.25)*.99;
   bulge(raw,pixels.data,fw,fh,fx,fw*((t>take&&t<escape+.6) ? .59 : .51),fh*(t>escape+.6 ? .42 : .32));
  }
  cam.getContext('2d').putImageData(pixels,0,0);
  ctx.save();ctx.beginPath();ctx.rect(0,0,1080,1080);ctx.clip();
  const z=1+.22*pulse(t,turn-.12,take-.03)+.53*pulse(t,take+.68,escape+.54,.23)+.76*pulse(t,mate-.64,mate+.56,.12);
  const cx=t<take-.04?685:25;
  ctx.translate(cx,1080);ctx.scale(z,z);ctx.translate(-cx,-1080);
  ctx.drawImage(board,0,0,1080,1080);
  if(t>turn&&t<take){
   const a=ease((t-turn)/.19);
   for(const target of p.targets)line(p.knight,target,teal,a);
   badge(p.knight,'!!',teal,a);
  }
  if(t>=take&&t<escape){
   line(p.check,p.king,red,ease((t-take)/.13));badge(p.knight,'??',red,pulse(t,take,take+.72,.1)*1.24);
   badge(p.check,'+',red,ease((t-take)/.12));
  }
  if(t>=mate&&t<mate+.66)badge(p.finish,'#',red,ease((t-mate)/.1));
  ctx.restore();timer(t);
  const hit=Math.max(...[turn,take,mate].map(m=>Math.exp(-Math.abs(t-m)*18)));
  const zoom=1+.1*pulse(t,turn-2,take-.15)+.15*pulse(t,take,mate+.7)+hit*.12;
  ctx.save();ctx.beginPath();ctx.rect(0,1080,1080,840);ctx.clip();
  ctx.translate(540,1250);ctx.scale(zoom,zoom);ctx.translate(-540,-1250);ctx.drawImage(cam,0,1080,1080,840);ctx.restore();
  if(hit>.02){ctx.fillStyle=t<take-.2?'#b6fff4':'#ff203c';ctx.globalAlpha=hit*.25;ctx.fillRect(0,0,1080,1920);ctx.globalAlpha=1}
  return out.data();
 };
}
async function render(src,dst,p){
 validate(p);
 const bin=path.resolve(__dirname,'../data/tools/ffmpeg.exe');
 const [bw,bh]=p.board,[fw,fh]=p.face,width=Math.max(bw,fw);
 const start=p.cuts[0][0],duration=p.cuts.at(-1)[1]-start;
 const draw=painter(p);
 const filter='[0:v]fps=60,split[b][f];[b]crop='+p.board.join(':')+',pad='+width+':ih[b1];[f]crop='+p.face.join(':')+',pad='+width+':ih[f1];[b1][f1]vstack';
 const args=['-nostdin','-v','error','-threads','3','-ss',String(start),'-t',String(duration),'-i',src];
 if(fs.existsSync(dst))throw Error('Choose a new output file');
 const enc=spawn(bin,['-f','rawvideo','-s','1080x1920','-pix_fmt','rgba','-framerate','60','-i','-',...args,'-map','0:v','-map','1:a:0','-c:a','aac','-b:a','256k','-c:v','libx264','-threads','4','-preset','veryfast','-crf','14','-pix_fmt','yuv420p','-n',dst],{windowsHide:true,stdio:['pipe','ignore','inherit']});
 const dec=spawn(bin,[...args,'-filter_complex_threads','2','-filter_complex',filter,'-an','-pix_fmt','rgba','-f','rawvideo','-'],{windowsHide:true,stdio:['ignore','pipe','inherit']});
 const done=c=>new Promise((res,rej)=>{c.on('error',rej);c.on('close',code=>code===0?res():rej(Error('FFmpeg exit '+code)))});
 let count=0;
 try{
  await Promise.all([done(enc),done(dec),pipeline(dec.stdout,async function*(input){
   const buf=Buffer.alloc(width*(bh+fh)*4);
   let pos=0;
   for await(const part of input){
    let offset=0;
    while(offset<part.length){
     const n=part.copy(buf,pos,offset,offset+buf.length-pos);
     pos+=n;offset+=n;
     if(pos===buf.length){yield Buffer.from(draw(buf,start+count/60));count++;pos=0}
    }
   }
   if(pos||Math.abs(count-duration*60)>2)throw Error('Incomplete source');
  },enc.stdin)]);
 }finally{enc.kill();dec.kill()}
 console.log(count+' frames');
}
module.exports={render,square,cutClock,validate,bulge,mouthAt};
if(require.main===module){
 const [src,dst,plan]=process.argv.slice(2);
 render(src,dst,JSON.parse(fs.readFileSync(plan,'utf8'))).catch(e=>{console.error(e);process.exitCode=1});
}
