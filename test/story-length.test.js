const test=require('node:test');
const assert=require('node:assert/strict');
const {select}=require('../lib/source-comedy');
const {semanticAccent,situation,localReactions}=require('../lib/situation');
const {captionsFor}=require('../lib/short-captions');
const {presetSettings}=require('../lib/short-presets');
const clip={...presetSettings('viral-streamer'),preset:'viral-streamer',start:0,end:23,captions:[]};
function accents(hook,hookAccent){
 const rows=captionsFor({...clip,titleStyle:'vault',hook,hookAccent}).preview.filter(r=>r.style==='Headline');
 assert.ok(rows.every(r=>r.from===0&&r.to===23));
 return rows.flatMap(r=>Array.from(r.text.matchAll(/6A7CFE&\}([^{}]+)/g),m=>m[1]));
}
test('Highlight subject, verb and object, including possessives',()=>{
 const hook='KSI’s biggest fan asked him to sign this photo';
 assert.deepEqual(accents(hook,semanticAccent(hook,'KSI','this photo')),['KSI’s','sign','photo']);
 const second='Kai had to pick the right movie';
 assert.deepEqual(accents(second,semanticAccent(second,'Kai Cenat','the right movie')),['Kai','pick','movie']);
});
test('Treat currency as one word and keep a three-word ceiling across lines',()=>{
 const hook='He told Max a horse joke for $1,000';
 assert.deepEqual(accents(hook,semanticAccent(hook,'Max','horse $1,000')),['Max','horse','$1,000']);
 assert.equal(accents('Kai Kai picked the wrong movie','Kai,picked,wrong,movie').length,3);
 assert.deepEqual(accents('Kai lost',semanticAccent('Kai lost','Kai')),['Kai']);
});
test('Use the named recipient and keep the result a surprise',()=>{
 const cues=['Milo, this joke is for you.', 'A dog walks into a bar.', 'Congratulations, you won $1,000.'].map(text=>({text}));
 const t=situation(cues,'Leo');
 assert.equal(t.hook,'He tried to make Milo laugh for $1,000');
 assert.deepEqual(accents(t.hook,semanticAccent(t.hook,'Leo',t.hookAccent)),['Milo','laugh','$1,000']);
});
test('Keep the prize and response but exclude the next act',()=>{
 const items=[[0,'A horse walks into a bar.'],[3,'Okay?'],[5,'[laughter]'],[6,'You know this one.'],[10,'[laughter]'],[14,'Yes!'],[16,'Oh my god!'],[19,'Congratulations, you won $1,000.'],[21,'Really?'],[22,'Thank you.'],[23,'Next, you want to try?']];
 const events=items.map(([t,utf8])=>({tStartMs:t*1000,segs:[{utf8}]}));
 const results=select(events,[],{creator:'Milo',media:{duration:50}});
 const pick=results.find(c=>c.exchange);
 assert.ok(pick.end>22&&pick.end<=23);
 assert.equal(pick.captions.at(-1).text,'Thank you.');
 assert.equal(select(events,[],{creator:'Milo',media:{duration:50}},()=>true).length,0);
});
test('Close after an explicit reaction without padding to the next topic',()=>{
 const rows=['I was playing.','Look there.','Hey.','What?','Huh.','AHHHHH','Whoa','That was terrifying','Another topic'].map((text,i)=>({text,start:i*2.5,end:i*2.5+2}));
 const [pick]=localReactions(rows,[],60);
 assert.ok(pick.end<20);
 assert.equal(pick.captions.at(-1).text,'That was terrifying');
 assert.equal(localReactions(rows.slice(0,7),[],60).length,0);
});
