// The preview and offline renderer share a deterministic timeline, in seconds.
(function(root){
const modes=['bed','lights','row','rewind','phone','board','list','clock','empty']
const chapters={rewind:[1,'THE REPLAY OPERATOR'],phone:[2,'THE DETECTIVE'],board:[2,'THE DETECTIVE'],list:[3,'THE PROJECT MANAGER'],clock:[4,'THE MATHEMATICIAN']}
const clamp=x=>Math.max(0,Math.min(x,1)),ease=x=>clamp(x)**2*(3-2*clamp(x))
function layout(lines){
 let end=0,group='',step=0
 return lines.map(item=>{
  if(!modes.includes(item.scene)||!Number.isFinite(item.duration)||item.duration<=0||typeof item.text!=='string')throw Error('Ongeldige scène')
  if(item.scene!==group){group=item.scene;step=0}
  const start=end
  end+=item.duration
  return {...item,start,end,step:step++}
 })
}
function draw(canvas,story,time){
 const g=canvas.getContext('2d'),t=Math.max(0,time)
 const i=Math.max(0,story.findLastIndex(x=>x.start<=t)),s=story[i],u=t-s.start,L=s.duration,k=s.step,mode=s.scene
 const chapter=chapters[mode],A=s.accent||'#ffcc82',W='#fff7e6',dim='#9aaac7',dark='#101933'
 const anch=chapter?(chapter[0]%2?815:465):mode==='bed'?810:640
 const show=ease(u*3.4),phase=t*3,pop=1-Math.exp(-7*u)*Math.cos(10*u)
 g.save();g.scale(canvas.width/1280,canvas.height/720);g.lineCap='round';g.lineJoin='round'
 function box(x,y,w,h,r,c,b=0){
  g.beginPath();g.roundRect(x,y,w,h,r)
  if(b){g.lineWidth=b;g.strokeStyle=c;g.stroke()}else{g.fillStyle=c;g.fill()}
 }
 function line(x,y,a,b,w,c){g.beginPath();g.moveTo(x,y);g.lineTo(a,b);g.lineWidth=w;g.strokeStyle=c;g.stroke()}
 function oval(x,y,w,h,c){g.fillStyle=c;g.beginPath();g.ellipse(x,y,w,h,0,0,Math.PI*2);g.fill()}
 function text(v,x,y,z,c=W,weight=700,align='center'){
  g.font=weight+' '+z+'px Arial';g.fillStyle=c;g.textAlign=align;g.fillText(v,x,y)
 }
 function tag(v,x,y,z=15,c=W){
  g.font='bold '+z+'px Arial';let w=g.measureText(v).width+26
  box(x-w/2,y-14,w,28,8,dark);box(x-w/2,y-14,w,28,8,c,1)
  text(v,x,y+5,z,c)
 }
 function glow(x,y,w,h,col){
  g.save();g.translate(x,y);g.scale(w,h)
  let a=g.createRadialGradient(0,0,0,0,0,1);a.addColorStop(0,col);a.addColorStop(1,'#ffffff00')
  oval(0,0,1,1,a);g.restore()
 }
 function lamp(x,power,width=190){
  g.save();g.globalAlpha*=power
  for(let n=0;n<12;n++){
   let w=width*(.72+n*.043)
   let a=g.createLinearGradient(0,-50,0,550);a.addColorStop(0,'#a5c5ff06');a.addColorStop(1,'#ffe1a802')
   g.fillStyle=a;g.beginPath();g.moveTo(x-25,-100);g.lineTo(x+25,-100);g.lineTo(x+w,540);g.lineTo(x-w,540);g.fill()
  }
  glow(x,539,width,18,'#ffffffa8');glow(x,540,width*.66,6,'#ffffffbd');glow(x,563,width*.78,44,'#ffffff22')
  g.restore()
 }
 function pawn(x,scale,pose,delay=0,bright=true){
  const beat=phase+delay,breath=Math.sin(beat)*2
  g.save();g.translate(x,539);g.scale(scale,scale)
  oval(0,2,43,5,'#0009')
  for(const mirror of [true,false]){
   g.save()
   if(mirror){g.scale(1,-.49);g.globalAlpha*=.13}
   if(!bright)g.globalAlpha*=.45
   let tilt=pose==='sleep'?-.34:pose==='check'?.14:Math.sin(beat)*.04
   g.rotate(tilt)
   const body=g.createLinearGradient(-34,0,34,0)
   ;['#54709e','#a6bfeb','#c3d6fd','#4d6591'].forEach((v,j)=>body.addColorStop([0,.27,.54,1][j],v))
   if(bright&&!mirror)glow(0,-63,78,94,'#ffffff33')
   for(const side of [-1,1]){
    let a=pose==='alarm'?2.43+Math.sin(beat*4)*.26:pose==='shrug'?1.93+Math.sin(beat)*.2:
      pose==='check'&&side===1?1.64+.16*Math.sin(beat*3):pose==='think'&&side===-1?2.54:
      pose==='point'&&side===-1?1.57+.33*Math.sin(beat):.31
    const px=side*16,py=-52+breath,ex=px+side*24*Math.sin(a),ey=py+24*Math.cos(a)
    line(px,py,ex,ey,12,'#dadce1')
    line(ex,ey,ex+side*Math.sin(a+.28)*14,ey+Math.cos(a+.28)*14,11,W)
   }
   g.beginPath();g.moveTo(-33,-7);g.lineTo(-18,-60+breath);g.quadraticCurveTo(0,-77+breath,18,-60+breath)
   g.lineTo(33,-7);g.quadraticCurveTo(34,3,0,1);g.quadraticCurveTo(-34,3,-33,-7);g.fillStyle=body;g.fill()
   let h=g.createRadialGradient(-7,-99+breath,2,0,-91+breath,26)
   h.addColorStop(0,'#fff');h.addColorStop(.58,'#dedfe4');h.addColorStop(1,'#777982')
   oval(0,-91+breath,23,23,h)
   box(-16,-102+breath,32,20,10,dark)
   for(let q of [-1,1]){
    const glance=pose==='check'?4:pose==='point'?-4:0
    const blink=pose==='sleep'||Math.sin(t*2.7+delay)>.992
    oval(q*6+glance,-92+breath,blink?3:2,blink?1:4,W)
   }
   box(-18,-72+breath,36,7,3,A)
   line(-9,-68+breath,-18+Math.sin(phase)*2,-50+breath,6,A)
   g.restore()
  }g.restore()
 }
 function clock(x,y,r,angle){
  oval(x,y,r,r,'#101116');g.strokeStyle=W;g.lineWidth=2;g.stroke()
  for(let j=0;j<12;j++){let a=j*Math.PI/6;line(x+(r-4)*Math.sin(a),y-(r-4)*Math.cos(a),x+(r-10)*Math.sin(a),y-(r-10)*Math.cos(a),2,W)}
  for(const [a,z] of [[angle,.77],[angle/12+1,.43]])line(x,y,x+Math.sin(a)*r*z,y-Math.cos(a)*r*z,3,W)
  oval(x,y,4,4,W)
 }
 const sky=g.createLinearGradient(0,0,0,720)
 sky.addColorStop(0,'#060a19');sky.addColorStop(.74,'#152347');sky.addColorStop(.76,'#101c38');sky.addColorStop(1,'#070d1d')
 box(0,0,1280,720,0,sky)
 for(let j=0;j<3;j++){
  g.beginPath()
  g.ellipse(640,755+j*20,915,475+j*50,-.13,Math.PI,Math.PI*2)
  g.strokeStyle='#b9ccff15';g.lineWidth=1;g.stroke()
 }
 for(let j=0;j<42;j++){
  const sx=(j*337+63)%1280,sy=236+(j*83)%276
  const r=1.6+.5*Math.sin(t*1.5+j)
  oval(sx,sy,r,r,'#cbdcff6a')
  if(j%9===0){line(sx-5,sy,sx+5,sy,1,'#ffdea998');line(sx,sy-5,sx,sy+5,1,'#ffdea998')}
 }
 line(0,540,1280,540,1,'#9cb7f347')
 glow(640,628,90,55,'#ffcb8217')
 oval(640,627,16,16,A);oval(647,621,15,15,'#0e1830')
 oval(651,624,2,2,W)
 line(510,627,596,627,1,'#b3c9f347');line(684,627,770,627,1,'#b3c9f347')
 text('N  I  G  H  T     S  H  I  F  T',640,674,13,'#c7d4ee',500)
 const ensemble=mode==='row'||mode==='empty'||mode==='lights'
 if(ensemble){
  for(let j=0;j<4;j++){
   const x=355+j*190,v=ease((u-.13*j)*3),gone=mode==='empty'?ease((u-.1*j)*5):0
   lamp(x,(mode==='empty'?1-gone:v)*.75,146)
   g.save();g.globalAlpha*=mode==='empty'?1-gone:v
   pawn(x,1.04,mode==='empty'?'sleep':mode==='lights'||k===0&&i>10?'alarm':['point','think','check','shrug'][j],j)
   if(mode==='lights'){glow(x,323,80,80,'#ffffff83');oval(x,321,21,24,W);box(x-9,343,18,8,2,dim)}
   else{oval(x,341,18,18,W);text(String(j+1),x,348,19,dark)}
   g.restore()
  }
  if(mode==='empty'||i>10&&mode==='row'){
   clock(640,253,45,mode==='empty'?0:Math.sin(t*35)*.3)
   if(mode==='empty')tag('OUT OF OFFICE',640,365)
  }
 }else{
  lamp(anch,.94+.06*Math.sin(t))
  const pose=mode==='bed'&&!k?'sleep':mode==='phone'?'check':mode==='board'?'point':mode==='list'?k===3?'alarm':'check':mode==='rewind'?(k===2?'shrug':'point'):'think'
  pawn(anch,1.03,pose)
 }
 for(let q=0;q<55;q++)oval((q*157+t*6)%1280,90+(q*67+t*4)%430,1,1,'#ffffff22')
 if(chapter){
  g.save();g.shadowBlur=14;g.shadowColor='#ffffff77'
  oval(anch,120,18,18,A);text(chapter[0],anch,127,19,dark)
  text(chapter[1],anch,176,26,W,900);g.restore()
 }
 let x=anch
 if(mode==='bed'){
  if(!k){
   box(x-121,488,242,42,19,'#777980');box(x-126,464,48,70,15,W);box(x+78,464,48,70,15,W)
   for(let j=0;j<3;j++)text('Z',x+45+16*j,403-j*30-8*Math.sin(t*3),17+j*4,'#ffffffc0')
  }else{
   box(x-156,504,312,29,8,W);box(x-167,436,15,104,4,dim);box(x-149,481,73,23,7,dim)
   oval(x,303,36,36,W);oval(x+15,292,35,35,'#29292b')
  }
 }
 if(mode==='rewind'){
  g.save();g.translate(x-192,358);g.scale(.86+.14*pop,.86+.14*pop)
  box(-116,-76,232,152,14,'#101114');box(-116,-76,232,152,14,W,2)
  text(k===3?'◀◀   0.25 ×':'▶   REC',-98,-53,13,W,700,'left')
  oval(0,26,70,14,W);oval(0,25,55,9,'#76777e')
  box(-42,-2,84,24,10,W);oval(0,-3,42,9,'#cacbd0')
  for(let j=-1;j<2;j++)line(18*j,-15,18*j+5*Math.sin(t*6),-27,2,dim)
  line(-96,56,96,56,2,dim);oval(96*(2*(k===3?1-u/L:u/L)-1),56,5,5,W)
  g.restore()
  if(k)tag(['','ENJOY YOUR MEAL','YOU TOO?','7 YEARS AGO'][k],x+78,318)
 }
 if(mode==='phone'){
  x+=177
  box(x-62,249,124,224,18,'#0b0c10');box(x-62,249,124,224,18,W,2);box(x-18,259,36,4,2,dim)
  for(let j=0;j<3;j++){
   if(k===0&&j>u*2)break
   const short=k===2&&j===2
   box(x+(short?14:-36),291+j*49,short?34:84,33,11,short?A:W)
   text(short?'K.':'OKAYYY',x+(short?31:6),313+j*49,15,dark)
  }
  if(k===2){glow(x+30,407,58,58,'#ffffff68');tag('?',anch,338,18)}
 }
 if(mode==='board'){
  for(let j=0;j<5;j++){
   const a=j*2*Math.PI/5-1.6,px=x+210+124*Math.cos(a),py=334+99*Math.sin(a)
   line(x+210,334,px,py,1,'#fff9');tag(['TONE','11:04 PM','PERIOD','WHY?','NO EMOJI'][j],px,py,13)
  }tag('K.',x+210,334,20)
 }
 if(mode==='list'){
  if(k===2)clock(x-188,334,77,0)
  else if(k===3){
   for(let j=0;j<6;j++){
    const a=x-290+(j%3)*70,b=272+Math.floor(j/3)*86-18*Math.sin(t*6+j)
    box(a,b,63,79,5,'#76777a');box(a+3,b+3,57,73,4,dark);oval(a+49,b+41,4,4,W)
   }
  }else{
   for(let j=0;j<4;j++){
    const y=250+j*45;box(x-278,y,21,21,4,W,2);text(['BREAD','COFFEE','MILK','...'][j],x-237,y+19,19,W,600,'left')
    if(!k&&u>.29*j){line(x-273,y+10,x-267,y+16,3,W);line(x-267,y+16,x-253,y-6,3,W)}
   }
  }
 }
 if(mode==='clock'){
  clock(x+199,336,73,t*2)
  tag(['ALARM  07:00','06:12 LEFT','06:11 LEFT','06:10 LEFT'][k%4],x+199,448,18)
 }
 // Captions grow from the margin opposite the subject.
 const right=anch<640
 const words=s.text.toUpperCase().split(/\s+/),rows=[[]]
 const weight=v=>v.replace(/[^A-Z0-9]/g,'')===s.focus.toUpperCase()
 let width=0,total=0
 for(const word of words){
  const big=weight(word),size=big?36:24
  g.font=(big?900:500)+' '+size+'px Arial'
  const w=Math.min(g.measureText(word).width,480)
  if(width+w>490){rows.push([]);width=0}
  rows.at(-1).push({word,w,size,big,at:total});width+=w+9;total+=Math.sqrt(word.length)+.7
 }
 const edge=right?1226:54
 line(edge,70,edge,70+rows.length*45,1.6,'#ffffff86')
 rows.forEach((row,j)=>{
  let xx=right?edge-19-row.reduce((n,a)=>n+a.w+9,0):edge+19
  for(let a of row){
   const f=i===0?1:ease((u-a.at/total*Math.max(.2,L-.48))/.095)
   if(f>0){
    g.save();g.globalAlpha=f
    const yy=106+j*45+(1-f)*6
    g.font=(a.big?900:500)+' '+a.size+'px Arial';g.fillStyle=a.big?A:W;g.textAlign='left'
    g.fillText(a.word,xx,yy,480)
    if(a.big)line(xx,yy+7,xx+a.w*f,yy+7,2.4,A)
    g.restore()
   }
   xx+=a.w+9
  }
 })
 if(i>0&&k===0&&mode!=='empty')box(0,0,1280,720,0,'rgba(0,0,0,'+(1-ease(u*8))+')')
 g.restore()
}
const api={layout,draw,modes}
if(typeof module!=='undefined')module.exports=api
else root.Motion=api
})(globalThis)
