const test=require('node:test');
const assert=require('node:assert/strict');
const {select,coloredFooter}=require('../lib/source-comedy');
const source={creator:'Test Live',media:{duration:30}};
const events=['Can you give me a chance?', 'Sure.', 'You sound like a duck.', '[laughter]', 'No way!', 'Milo, over here.'].map((utf8,i)=>({tStartMs:[100,2400,4600,7000,8900,10800][i],segs:[{utf8}]}));
test('A complete comeback keeps its context, then stops at the next person',()=>{
 const [pick]=select(events,[],source);
 assert.equal(pick.start,0);
 assert.equal(pick.captions.at(-1).text,'No way!');
 assert.ok(pick.end<10.8);
 assert.equal(pick.hookAccent,'wrong question');
 assert.equal(select(events,[],source,()=>true).length,0);
 assert.equal(select(events.filter(e=>e.tStartMs!==7000),[],source).length,0);
});
test('Repeated colored source subtitles trigger a trim but a flash does not',()=>{
 const data=Buffer.alloc(320*180*3*4);
 for(let f=0;f<4;f++){
  for(let x=70;x<130;x++)data[((180*f+165)*320+x)*3+1]=255;
  if(f===0)assert.equal(coloredFooter(data),0);
 }
 assert.ok(coloredFooter(data)>.08&&coloredFooter(data)<.14);
});

test('recurring magenta and cyan captions share one lower band',()=>{
 const data=Buffer.alloc(320*180*3*17);
 for(const frame of [1,3,7,9]){
  for(let x=80;x<160;x++)data.set(frame===7?[0,210,210]:[215,5,170],((frame*180+165)*320+x)*3);
 }
 assert.ok(coloredFooter(data)>.09);
});
