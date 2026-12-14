const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {captionsFor,openingQuestion,timedWords,timestampedSegments}=require('../lib/short-captions');
const {chooseFraming,checkRender}=require('../lib/short-video');
const {run}=require('../lib/media');

const segment={start:3,end:6,text:'Wat gebeurt er hier?',words:[
  {text:'Wat',start:3,end:3.3},{text:'gebeurt',start:3.6,end:4.2},
  {text:'er',start:4.3,end:4.6},{text:'hier?',start:5,end:6}
]};
const base={start:2,end:12,captions:[segment],safeZone:'shorts',hook:'Wat gebeurt er hier?',emphasis:true};

test('Woordmarkering bewaart bronseconden, pauzes, tekst en de korte hook',()=>{
  const {ass,warnings}=captionsFor(base);
  assert.deepEqual(warnings,[]);
  assert.match(ass,/0:00:01\.60,0:00:02\.20,Caption/);
  assert.match(ass,/0:00:01\.30,0:00:01\.60,Caption/);
  assert.match(ass,/0:00:00\.00,0:00:02\.60,Hook/);
  assert.match(ass,/4CCCDF&\}GEBEURT/);
  assert.equal(openingQuestion(base.captions,2,12),'Wat gebeurt er hier?');
});

test('Bewerkte segmenttekst behoudt segmenttijdcodes en gebruikt geen oude woordmarkering',()=>{
  const {ass,warnings}=captionsFor({...base,captions:[{...segment,text:'What happened here?'}]});
  assert.match(ass,/0:00:01\.00,0:00:04\.00,Caption/);
  assert.doesNotMatch(ass,/4CCCDF/);
  assert.equal(timedWords({...segment,text:'What happened here?'}),null);
  assert.match(warnings.join(' '),/segmenttijdcodes/);
  const clipped=captionsFor({...base,start:4,captions:[{...segment,words:undefined}]});
  assert.doesNotMatch(clipped.ass,/Dialogue: 0/);
  assert.match(clipped.warnings.join(' '),/clipgrens/);
});

test('Ontbrekende Whisper-grenzen worden niet ingevuld met de volledige audiolengte',()=>{
  assert.deepEqual(timestampedSegments([
    {text:'Missing start',timestamp:[null,2]},
    {text:'Missing end',timestamp:[2,null]},
    {text:'Beyond source',timestamp:[2,12]},
    {text:' Dit klopt. ',timestamp:[2,4]},
    {text:'This checks out.',timestamp:[5,9]}
  ],10),{omitted:3,segments:[
    {text:'Dit klopt.',start:2,end:4},
    {text:'This checks out.',start:5,end:9}
  ]});
});

test('Caption- en hooktekst kan geen ASS-sturing invoegen',()=>{
  const {ass}=captionsFor({...base,hook:'{\\pos(0,0)} Kijk',captions:[{start:2,end:5,text:'{\\clip(0,0,1,1)} Kijk'}]});
  assert.doesNotMatch(ass,/\{\\(?:pos\(0,0|clip)/i);
});

test('Kadrering houdt een gedeelde uitsnede stabiel en bewaart uiteenliggende reacties',()=>{
  const face=(x,y=.45)=>({x,y,w:.075,h:.16});
  const sample=(...faces)=>({faces,motion:Array(16).fill(0)});
  const shared=chooseFraming([sample(face(.46),face(.54)),sample(face(.47),face(.55))],16/9,385);
  assert.equal(shared.layout,'track');
  assert.equal(shared.tracking.points[0],shared.tracking.points[1]);
  assert.equal(chooseFraming([sample(face(.2),face(.8))],16/9,385).layout,'blur');
  assert.equal(chooseFraming([sample(face(.5,.8))],16/9,385).layout,'blur');
  const motion=sample(face(.5));
  motion.motion.fill(.07,0,6);
  assert.equal(chooseFraming([sample(face(.5)),motion],16/9,385).layout,'blur');
});

test('Sprekerprioriteit vereist meerdere overeenkomende metingen tijdens getimede spraak',()=>{
  const sample=speech=>({speech,motion:Array(16).fill(0),faces:[
    {x:.44,y:.45,w:.075,h:.16,lipMotion:15},
    {x:.54,y:.45,w:.075,h:.16,lipMotion:3}
  ]});
  const timed=chooseFraming(Array.from({length:10},()=>sample(true)),16/9,385,0,.25);
  assert.equal(timed.layout,'track');
  assert.ok(timed.speakerSamples>0);
  const unconfirmed=chooseFraming(Array.from({length:10},()=>sample(false)),16/9,385,0,.25);
  assert.equal(unconfirmed.speakerSamples,0);
});

test('Een kort transcript krijgt geen lange caption bij een verdachte segmenttijdcode',()=>{
  const {ass,warnings}=captionsFor({start:0,end:38,captions:[{start:0,end:33,text:'Okay, I will check.'}]});
  assert.doesNotMatch(ass,/Dialogue: 0/);
  assert.match(warnings.join(' '),/Onwaarschijnlijk lange captiontijdcode/);
});

test('Uitvoercontrole signaleert zwart beeld, stilstand, stilte en een doorgeknipt transcript',async()=>{
  const dir=await fs.mkdtemp(path.resolve('test-output','qc-'));
  try{
    const file=path.join(dir,'black-silent.mp4');
    await run(['-f','lavfi','-i','color=black:s=1080x1920:r=12','-f','lavfi','-i','anullsrc=r=48000',
      '-t','4','-c:v','libx264','-preset','ultrafast','-c:a','aac',file],undefined,undefined,undefined,undefined,true);
    const clip={start:5,end:9,captions:[{start:8,end:10,text:'Een zin zonder einde'}]};
    const {warnings}=await checkRender(file,clip,{audio:true});
    for(const expected of [/Zwarte beelden/,/Stilstaand beeld/,/aaneengesloten stilte/,/clipgrens/]){
      assert.match(warnings.join('\n'),expected);
    }
  }finally{
    await fs.rm(path.join(dir,'black-silent.mp4'),{force:true});
    await fs.rmdir(dir);
  }
});

test('Twee sprekers wisselen zonder pan, twijfel en actie houden het volledige beeld',async()=>{
 const {speakerFraming}=require('../lib/short-video');
 const {render,probe}=require('../lib/media');
 const samples=Array.from({length:20},(_,i)=>({
  speech:true,motion:Array(16).fill(0),
  faces:[.25,.75].map((x,k)=>({x,y:.45,w:.09,h:.2,score:.95,lipMotion:k===Number(i>=10)?19:1}))
 }));
 const decide=()=>speakerFraming(samples,16/9,385,390);
 const result=decide();
 assert.equal(result.layout,'track');
 assert.equal(result.tracking.cuts.length,1);
 samples[3].motion.fill(.1,10);
 assert.equal(decide().layout,'blur');
 samples.forEach(s=>{s.speech=false;s.motion.fill(0);});
 assert.equal(decide().layout,'blur');
 const dir=await fs.mkdtemp(path.resolve('test-output','speaker-'));
 const src=path.join(dir,'source.mp4');
 await run(['-f','lavfi','-i','color=red:s=640x360:r=20,drawbox=x=320:y=0:w=320:h=360:c=blue:t=fill',
  '-t','5','-c:v','libx264',src],undefined,undefined,undefined,undefined,true);
 const clip={...base,id:'test',revision:1,captionFont:'Arial',start:0,end:5,layout:'track',tracking:result.tracking,
  captions:[{start:1,end:2,text:'Een test.',words:[{text:'Een',start:1,end:1.5},{text:'test.',start:1.5,end:2}]}]};
 const {output}=await render(src,clip,dir);
 const file=path.join(dir,output),info=await probe(file);
 assert.deepEqual([info.width,info.height],[1080,1920]);
 const {data}=await run(['-i',file,'-vf','crop=16:16:532:952,scale=1:1','-pix_fmt','rgb24','-f','rawvideo','pipe:1']);
 const cut=result.tracking.cuts[0]*5;
 assert.equal(data.length,300);
 for(let frame=0;frame<100;frame++)assert.ok(data[frame*3+(frame<cut?0:2)]>200,'Verkeerde uitsnede op frame '+frame);
});
