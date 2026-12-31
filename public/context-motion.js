(function(){
'use strict';
// Transparent canvas coordinates shared by preview, history and export.
// The badge has its own clock: its first overshoot coincides with the word.
const W=576,H=560;
const clip=n=>Math.min(1,Math.max(0,n)), smooth=n=>clip(n)**2*(3-2*clip(n));
function spring(x){ x=clip(x);return 1-Math.exp(-6.9*x)*(Math.cos(x*10.4)+.48*Math.sin(x*10.4)) }
function round(c,x,y,w,h,r){ c.beginPath();c.roundRect(x,y,w,h,r);c.closePath() }
function circle(c,x,y,r){c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill()}
function symbol(c,cat,t,hit){
 const p=clip((t-hit+.105)/.38);if(!p)return;
 c.save();c.translate(cat?155:134,134);c.rotate((cat?.20:-.1)+(cat?-1:1)*(spring(p)-1)*1.14);
 const z=spring(p); c.scale(z,z);c.shadowBlur=12;c.shadowColor='#080c1777';c.shadowOffsetY=6;
 c.fillStyle=cat?'#ff6463':'#ffdf23';circle(c,0,0,47);c.shadowColor='transparent';
 if(cat){
  c.fillStyle='#fff';
  for(let i=0;i<4;i++){c.beginPath();c.ellipse([-23,-9,9,23][i],[-5,-18,-18,-5][i],6.7,9.5,(i-1.5)*.37,0,Math.PI*2);c.fill()}
  c.beginPath();c.moveTo(-18,10);c.bezierCurveTo(-7,-8,7,-8,18,10);c.bezierCurveTo(28,26,13,28,5,24);c.quadraticCurveTo(0,22,-5,24);c.bezierCurveTo(-13,28,-28,26,-18,10);c.fill();
 }else{
  c.lineWidth=7.6;c.strokeStyle='#16131b';c.lineJoin=c.lineCap='round';
  for(let i=0;i<2;i++){
   c.beginPath();c.moveTo(-16,4);c.lineTo(-16,-11);c.quadraticCurveTo(-16,-19,-8,-19);c.lineTo(13,-19);c.moveTo(4,-28);c.lineTo(14,-19);c.lineTo(4,-10);c.stroke();c.rotate(Math.PI);
  }
 }
 c.restore()
}
function paint(c,media,t,row,width=W,height=H){
 const D=row.duration,cat=row.badge!=='repost',moving=row.motion!=='none';
 if(!moving)t=D/2;
 const s=moving?clip(t/.45):1,e=moving?smooth((t-D+.19)/.19):0,dir=cat?1:-1,z=.32+.68*spring(s)-e*.52;
 const w=cat?354:300,h=cat?354:382;
 c.save();c.scale(width/W,height/H);c.translate(W/2+dir*(1-s)**4*135-dir*e*85,H/2+116*(1-s)**4+e*116+Math.sin(t*5)*3);
 if(moving)c.globalAlpha*=clip(t/.064)*(1-e);c.rotate(dir*((1-s)**4*.31-.028*Math.sin(Math.PI*s)-.027+e*.19));
 c.scale(z,z);
 c.shadowColor='#0908178c';c.shadowBlur=22*width/W;c.shadowOffsetY=13*height/H;
 c.fillStyle='#14131e';round(c,-w/2-5,-h/2-5,w+10,h+10,34);c.fill();
 c.shadowColor='transparent';
 const g=c.createLinearGradient(-w/2,-h/2,w/2,h/2);
 g.addColorStop(0,'#ffffff');g.addColorStop(.58,'#fff6f1');g.addColorStop(1,'#ff746f');
 c.fillStyle=g;round(c,-w/2-4,-h/2-4,w+8,h+8,33);c.fill();
 c.save();round(c,-w/2,-h/2,w,h,29);c.clip();c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';
 const m=1+.035*smooth(t/D);
 c.drawImage(media,-w*m/2,-h*m/2,w*m,h*m);
 const x=-w*.9+w*2.6*(t-.055)/.32;
 const shine=c.createLinearGradient(x-85,-45,x+77,12);
 shine.addColorStop(0,'#ffffff00');shine.addColorStop(.56,'#ffffff3c');shine.addColorStop(1,'#ffffff00');
 if(moving){c.fillStyle=shine;c.fillRect(-w/2,-h/2,w,h);} c.restore();
 if(row.badge!=='plain')symbol(c,cat,moving?t:row.hit+.4,row.hit);
 c.restore()
}
const api={width:W,height:H,paint};
if(typeof module==='object')module.exports=api;
else globalThis.cvContextMotion=api;
})();
