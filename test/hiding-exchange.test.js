'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {proposals}=require('../lib/hiding-exchange');
const {scan}=require('../lib/reveal-stories');
const {ranked}=require('../lib/offline-selection');
const {tracker}=require('../lib/selection-trace');

const source={title:'Friends play hide-and-seek',language:'en',media:{width:1920,height:1080,duration:600,audio:true}};
const options={preset:'viral-streamer',range:'story',asr:true,selection:'auto',storyMix:true,language:'auto',threshold:25};
const repeated=['Who’s that?','Is that Kim?','Kim, I see you!','Yes, Pat.','I see you.','Yes, Pat.',
 'I’m right here.','I’m right here.','Okay, I’m gonna come out.','Come on out, buddy.','I’m coming, I’m coming.',
 'You suck at this.','Damn, dude.','There’s something I have to tell you.','What?',
 'I’m not actually the purple dragon.','It’s Terry.','Oh god, that’s even worse.','Sorry.','Who is left?'];
const short=['I found you, Jo!','No, it is Lee.','Come out of there!','I am not really a wizard.',
 'I am actually Alex.','No way!'];
function cues(lines){
 return lines.map((text,i)=>{
  const start=99+i*1.5,labels=text.split(' '),step=1.4/labels.length;
  return {text,start,end:start+1.4,language:'en',quality:.95,timing:'aligned',
   key:text.toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim(),
   words:labels.map((text,j)=>({text,start:start+j*step,end:start+(j+1)*step-.01}))};
 });
}
const run=(rows,meta=source)=>[...proposals(rows,meta)];
test('keep the first counter intact and rank the complete exchange above its nested disclosure',()=>{
 const rows=cues(repeated),before=structuredClone(rows);
 const trace=tracker({}),picks=scan(rows,{source,options,trace});
 assert.ok(picks.some(p=>p.kind==='disclosure'));
 const winners=ranked(picks,trace,()=>false,{storyMix:true});
 assert.deepEqual(winners.map(p=>p.kind),['hidden-identity']);
 const [p]=winners;
 assert.equal(p.hook,rows[2].text);
 assert.equal(p.peak,rows[16].start);
 assert.deepEqual(p.captions.map(r=>r.text),[...repeated.slice(2,4),...repeated.slice(8,19)]);
 assert.equal(p.captions[1].start,rows[3].start);
 assert.equal(p.segments.length,2);
 assert.ok(p.segments[0].end<=rows[4].start&&p.segments[1].start>=rows[7].end);
 assert.deepEqual(rows,before);
});
test('a different challenge and an explicit reply need no repetition or artificial cut',()=>{
 const rows=cues(short);
 assert.deepEqual(run(rows,{name:'HIDE N SEEK'}),[{type:'hidden-identity',parts:[[0,5,.35]],beat:4,name:short[0]}]);
 assert.deepEqual(run(rows,{title:'Backstage costume interviews'}),[]);
 assert.deepEqual(run(rows,{}),[]);
 assert.equal(run(cues([short[0],short[1],...short])).length,1);
});
test('a bare acknowledgement requires corroboration, and a reveal needs its own complete response',()=>{
 for(const [i,t] of [[0,'Hey, Jo!'],[1,'Yes, Lee.'],[1,'No, it’s Jo.'],[1,'It’s me.'],[2,'Come to dinner.'],
  [3,'I am a wizard.'],[4,'It’s fine.'],[4,'It’s Wizard.'],[5,'Talking about the next round.'],[5,'No way…']]){
  assert.deepEqual(run(cues(short.with(i,t))),[],t);
 }
 for(let i=0;i<short.length;i++)assert.deepEqual(run(cues(short.filter((_,k)=>k!==i))),[],short[i]);
 for(const [i,t] of [[4,'Where are you?'],[5,'Yes, Jody.'],[7,'I’m right outside.'],[11,'Next challenge!']])
  assert.deepEqual(run(cues(repeated.with(i,t))),[],t);
});
test('never bridge a cut, incompatible speakers, disputed speech or an unrelated gap',()=>{
 for(const change of [
  r=>{r[4].chapterEnd=true;},
  r=>{r[14].chapterStart=true;},
  r=>{r[2].speaker=r[3].speaker=0;},
  r=>{r[16].speaker=r[17].speaker='B';},
  r=>{r[3].words[1].text='@Pat.';},
  r=>{r[16].words[1].text='somebody.';},
  r=>{r.slice(8).forEach(q=>{q.start+=3;q.end+=3;});}
 ]){
  const rows=cues(repeated);
  change(rows);
  assert.deepEqual(run(rows),[]);
 }
 const rows=cues(repeated);
 rows[2].speaker=rows[16].speaker='A';
 rows[3].speaker=rows[17].speaker='B';
 assert.equal(run(rows).length,1);
});
test('the standard scan also protects omitted speech, accepted edits and blocked frames',()=>{
 const rows=cues(repeated);
 const hidden=opts=>scan(rows,{source,options,...opts}).filter(p=>p.kind==='hidden-identity');
 const used=hidden();
 assert.equal(used.length,1);
 assert.deepEqual(hidden({used}),[]);
 assert.deepEqual(hidden({insets:new Set([Math.floor(rows[3].start)])}),[]);
 rows[5].private=true;
 assert.deepEqual(hidden(),[]);
});
