const test=require('node:test');
const assert=require('node:assert/strict');
const {options}=require('../lib/layers');
const {captionsFor,contextTiming,contextPose,contextBox,safeZone,claughCaptions}=require('../lib/short-captions');
const {inspectTimeline}=require('../lib/preflight');

const plate={kind:'text',id:'rule',at:.5,duration:1.2,text:'FIRST TO SCORE',label:'CORE CHRISTMAS',keepClear:true,tint:'FFA001'};
const smooth={...plate,motion:'smooth'};
const base={start:5,end:7,outputRatio:'9:16',hookEnabled:false,hideCaptions:true,captions:[]};
const doc=(...layers)=>({...base,...options({layers})});
const result=(...layers)=>captionsFor(doc(...layers));
const lines=ass=>ass.split('\n').filter(l=>l.startsWith('Dialogue: 5,'));

test('motion persists only on a text layer and omission preserves old static output',()=>{
 assert.ok(!('motion' in doc(plate).layers[0]));
 for(const motion of ['none','fade','smooth'])assert.equal(doc({...plate,motion}).layers[0].motion,motion);
 for(const motion of [null,'','SMOOTH','constructor',0,{},['smooth'],'{\\move}'])
  assert.throws(()=>doc({...plate,motion}),/tekstanimatie/);
 assert.ok(!('motion' in doc({...plate,kind:'effect',style:'dim',motion:'smooth'}).layers[0]));
 const legacy=result(plate);
 assert.deepEqual(legacy,result({...plate,motion:'none'}));
 assert.equal(lines(legacy.ass).length,2);
 assert.match(lines(legacy.ass)[0],/^Dialogue: 5,0:00:00\.50,0:00:01\.70,Explanation,,0,0,0,,\{\\an5\\pos\(/);
 assert.doesNotMatch(legacy.ass,/\\(?:move|alpha|t)\b/);
 assert.deepEqual(result({...smooth,enabled:false}),result());
});

test('one continuous, monotone 300/240 ms rise with a still hold and no pulse',()=>{
 const plan=contextTiming(smooth);
 const at=t=>contextPose(plan,t);
 assert.equal(at(.499),null);
 assert.deepEqual(at(.5),{dy:12,opacity:0});
 assert.equal(at(.65).dy,6);
 assert.ok(Math.abs(at(.65).opacity-.5)<.002);
 assert.deepEqual(at(.8),{dy:0,opacity:1});
 assert.deepEqual(at(1.46),{dy:0,opacity:1});
 assert.equal(at(1.58).dy,-4);
 assert.ok(Math.abs(at(1.58).opacity-.5)<.002);
 assert.ok(at(1.699).opacity<.005);
 assert.equal(at(1.70),null);
 let prev=at(.5);
 for(let ms=501;ms<1700;ms++){
  const pose=at(ms/1000);
  assert.ok(pose.dy<=prev.dy&&pose.dy>=-8&&prev.dy-pose.dy<.08);
  assert.ok(Math.abs(pose.opacity-prev.opacity)<.01);
  assert.ok(ms<=800?pose.opacity>=prev.opacity:pose.opacity<=prev.opacity);
  prev=pose;
 }
 const fade=contextTiming({...plate,motion:'fade'});
 for(const t of [.5,.516,.65,.8,1.3,1.583,1.699])
  assert.deepEqual(contextPose(fade,t),{dy:0,opacity:at(t).opacity});
 assert.doesNotMatch(result({...plate,motion:'fade'}).ass,/\\move/);
});

test('CLAUGH headlines ease into the same hold with smaller frame steps and unchanged word cues',()=>{
 const title={...smooth,label:'',headline:true,claughAccent:true};
 const plan=contextTiming(title),legacy=contextTiming(smooth);
 const peak=(p,hz)=>{
  let step=0,fade=0,prev=contextPose(p,p.from);
  for(let i=1;i<=p.ticks*hz/100;i++){
   const now=contextPose(p,p.from+i/hz)||{dy:-p.up,opacity:0};
   assert.ok(now.dy<=prev.dy);
   step=Math.max(step,prev.dy-now.dy);
   fade=Math.max(fade,Math.abs(now.opacity-prev.opacity));
   prev=now;
  }
  return {step,fade};
 };
 assert.deepEqual(plan,{...legacy,down:9,up:6,headline:true});
 for(const hz of [24,25,30,50,60]){
  const before=peak(legacy,hz),after=peak(plan,hz);
  assert.ok(after.step<before.step*.67&&after.fade<before.fade*.88);
 }
 assert.deepEqual(contextPose(plan,.8),{dy:0,opacity:1});
 assert.deepEqual(contextPose(plan,1.46),{dy:0,opacity:1});
 for(const motion of ['none','fade',undefined])
  assert.deepEqual(contextTiming({...title,motion}),contextTiming({...plate,motion}));
 assert.deepEqual(contextTiming({...title,claughAccent:undefined}),legacy);
 const words=['Take','a','card'].map((text,i)=>({text,start:i/2,end:(i+1)/2}));
 const clip={...claughCaptions,start:0,end:2,captions:[{start:0,end:1.5,text:'Take a card',words}]};
 const cues=layers=>captionsFor({...clip,layers}).ass.split('\n').filter(l=>l.includes(',Caption,'));
 assert.ok(cues([]).length>=3);
 assert.deepEqual(cues([title]),cues([]));
});

test('finished-time rounding, very short text and trimmed tails retain readable frames',()=>{
 for(const seconds of [.04,.07,.08,.19,.4,.79,.8,1,100,359]){
  const row={...smooth,at:.507,duration:seconds};
  const p=contextTiming(row);
  assert.equal(p.from,.51);
  assert.equal(p.ticks,Math.round(seconds*100));
  assert.ok(p.enter+p.leave<p.ticks);
  assert.deepEqual(contextPose(p,p.from+seconds/2),{dy:0,opacity:1});
  assert.equal(contextPose(p,p.to),null);
  if(seconds<.08)assert.deepEqual(contextPose(p,p.from),{dy:0,opacity:1});
 }
 const p=contextTiming(smooth,.9);
 assert.deepEqual([p.enter,p.leave,p.up,p.down],[15,12,4,6]);
 assert.equal(contextPose(p,.575).dy,3);
 assert.equal(contextPose(p,.9),null);
 const clipped={...smooth,at:1.6};
 assert.equal(lines(result(clipped).ass).length,2*(15+1+12));
 assert.deepEqual(result(plate,{...smooth,id:'tail',at:1.999}),result(plate));
});

test('one logical explanation per line despite ASS keys, no duplicate preflight findings',()=>{
 const {ass,preview,warnings}=result(smooth);
 assert.deepEqual(warnings,[]);
 assert.deepEqual(preview.map(c=>[c.style,c.from,c.to]),Array(2).fill(['Explanation',.5,1.7]));
 const events=lines(ass);
 assert.equal(events.length,2*(30+1+24));
 assert.match(events[0],/\\move\(.+,0,10\)\\alpha&HFF&/);
 assert.match(events[14],/\\t\(0,10,\\alpha/);
 assert.match(events[30],/0:00:00\.80,0:00:01\.46,Explanation.*\\pos/);
 for(let i=0;i<events.length;i++){
  const [,start,end]=events[i].split(',');
  assert.ok(end>start);
  if(i%55)assert.equal(start,events[i-1].split(',')[2]);
 }
 const a={...smooth,id:'a'},b={...smooth,id:'b',at:.8};
 const collision=result(a,b);
 assert.equal(collision.warnings.length,1);
 const check=inspectTimeline({...doc(a,b),export:{warnings:collision.warnings}},{duration:2,audio:true},collision.warnings);
 assert.equal(check.findings.filter(f=>f.check==='captions').length,1);
 assert.equal(check.cues.length,0);
 assert.deepEqual(result(a,{...b,at:1.7}).warnings,[]);
});

test('moving ink stays within all safe frames and overlap is limited to shared travel',()=>{
 for(const outputRatio of ['9:16','4:5','16:9','1:1','original'])for(const y of [0,1]){
  const clip={...base,outputRatio,inputMedia:{width:720,height:576},safeInset:36};
  const row={...smooth,y,size:1},z=safeZone(clip);
  const b=contextBox(row,clip),minTop=outputRatio==='9:16'?344:z.top;
  const {preview,warnings}=captionsFor({...clip,layers:[row]});
  assert.deepEqual(warnings,[]);
  assert.ok(b.y-8>=minTop&&b.y+b.h+12<=1920-z.bottom);
  assert.equal(preview[0].contextBounds.top,b.y-8);
  assert.equal(preview[0].contextBounds.bottom,b.y+b.h+12);
  for(const l of b.lines)assert.ok(l.y-8-l.size/2-l.border>=minTop&&l.y+12+l.size/2+l.border<=1920-z.bottom);
 }
 const top={...smooth,y:.35};
 const below={...plate,id:'lower',y:.35+(contextBox(top,base).h+4)/1920,at:.5,duration:.12};
 assert.deepEqual(result({...top,motion:'none'},below).warnings,[]);
 assert.match(result(top,below).warnings[0],/overlappen/);
 assert.match(result(below,top).warnings[0],/overlappen/);
 assert.deepEqual(result(top,{...below,at:1}).warnings,[]);
 assert.deepEqual(result({...below,at:1},top).warnings,[]);
 assert.deepEqual(result(top,{...below,at:top.at,duration:top.duration,motion:'smooth'}).warnings,[]);
 const above={...plate,id:'upper',y:top.y-(contextBox(top,base).h+4)/1920,at:.5};
 assert.match(result(top,above).warnings[0],/overlappen rond 1\.6 s/);
 assert.match(result(above,top).warnings[0],/overlappen rond 1\.6 s/);
 assert.deepEqual(result(top,{...above,duration:1}).warnings,[]);
});
