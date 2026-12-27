'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {mark}=require('../lib/quiet-fragments');
const {timedWords,captionsFor,claughCaptions,editCaption,montageCaptions}=require('../lib/short-captions');
const origin=10;
const word=(text,start,end,extra)=>({text,start,end,...extra});
const line=words=>({text:words.map(x=>x.text).join(' '),language:'en',start:words[0].start,end:words.at(-1).end,timing:'aligned',words,quality:.95});
function lines(){
 return [line([word('What',10.22,10.36),word('a',10.37,10.5),word('f',10.5,10.71),word('strange',10.84,11.02),word('thing!',11.05,11.2)]),
  line([word('Holy',12.15,12.41),word('sht!',12.41,12.58,{checkText:true})])];
}
const sound=(gaps=[[.53,.81],[2.57,2.95]],level=0)=>{
 const x=new Float32Array(4*16000).fill(.059);
 for(const [a,b] of gaps)x.fill(level,Math.round(a*16000),Math.round(b*16000));
 return x;
};
function render(captions){
 return captionsFor({...claughCaptions,captions,start:origin,end:14,layout:'blur',safeZone:'tiktok',hookEnabled:false});
}
test('Two interrupted sounds stay editable but are white pause signs in both CLAUGH render paths',()=>{
 const cues=lines(),old=structuredClone(cues),out=mark(cues,sound(),origin);
 assert.deepEqual(cues,old);
 assert.equal(out[0].text,old[0].text);
 assert.equal(out[1].text,old[1].text);
 assert.deepEqual(out[0].words[2],{...old[0].words[2],checkText:true,cutSound:true});
 assert.deepEqual(out[1].words[1],{...old[1].words[1],cutSound:true});
 for(const c of out)assert.ok(timedWords(c));
 const shown=render(out);
 assert.ok(shown.warnings.some(w=>w.includes('Geluid onderbroken')));
 assert.match(shown.ass,/…/);
 assert.doesNotMatch(shown.ass,/\\N…|\\N\{[^}]*\}…/);
 assert.match(shown.preview.find(r=>r.from<=.39&&r.to>.39).text,/A\{\\1c\}…/);
 assert.match(shown.preview.find(r=>r.from<=2.46&&r.to>2.46).text,/HOLY…/);
 assert.doesNotMatch(shown.ass,/SHT!|\\1c&H\w+&\}…/);
 for(const t of [.6,2.5]){
  const frame=shown.preview.find(r=>r.style==='Caption'&&r.from<=t&&t<r.to);
  assert.match(frame.text,/…/);
  assert.doesNotMatch(frame.text,/\\1c&H/);
 }
 assert.match(shown.preview.find(r=>r.from<=.89&&r.to>.89).text,/\\1c&H\w+&\}STRANGE/);
 const recut=montageCaptions({segments:[{start:12,end:13},{start:10,end:11.5}],captions:out});
 assert.ok(recut[0].words.at(-1).cutSound);
 assert.equal(recut[1].words[2].start,1.5);
});
test('Confirm or replace reverses one pause sign without affecting any other timestamp',()=>{
 const out=mark(lines(),sound(),origin);
 const confirm=editCaption(out[0],'checkText',false,2);
 const corrected=editCaption(out[0],'text','very',2);
 const rewritten=editCaption(out[0],'text','What a very strange thing!');
 for(const cue of [confirm,corrected,rewritten]){
  assert.ok(cue);
  assert.ok(!cue.words[2].checkText&&!cue.words[2].cutSound);
  assert.equal(cue.words[2].start,10.5);
  assert.ok(out[1].words[1].checkText&&out[1].words[1].cutSound);
  assert.doesNotMatch(render([cue]).ass,/…/);
 }
 assert.equal(confirm.words[2].text,'f');
 assert.match(render([corrected]).ass,/VERY/);
});
test('Silence alone, soft speech and ordinary restarts do not identify a fragment',()=>{
 const cues=lines();
 for(const x of [sound([]),sound([[.53,.81]]),sound([[.53,.59],[2.57,2.71]]),sound(undefined,.003),
   sound([[0,.53],[2.57,3]]),sound([[.53,1.8],[2.57,2.94]]),sound([[.75,.95],[2.73,3]]),sound().fill(0),sound().fill(NaN),null]){
  assert.equal(mark(cues,x,origin),cues);
 }
 for(const v of ['key','major','word','letter','code']){
  const rows=lines();rows[0].words[3].text=v;rows[0]=line(rows[0].words);
  assert.equal(mark(rows,sound(),origin),rows);
 }
 const rows=lines();rows[0].words[2].text='very';rows[0]=line(rows[0].words);
 assert.equal(mark(rows,sound(),origin),rows);
 assert.equal(mark(cues,sound(),0),cues);
});
test('Manual, uncertain, sensitive, translated or malformed cues never authorize a mask',()=>{
 for(const patch of [{manual:true},{locks:{captions:true}},{sensitive:true},{privacyReview:{}},{language:'nl'},
   {timing:'estimated'},{translated:true},{blocked:true},{text:'mismatch'},{repetitionDetected:true}]){
  const c=lines();Object.assign(c[0],patch);
  assert.equal(mark(c,sound(),origin),c);
 }
 const c=lines();c[0].words[1].manual=true;
 assert.equal(mark(c,sound(),origin),c);
});

test('An estimated word in a separate cue cannot vouch for a gap or veto measured speech elsewhere',()=>{
 const rows=lines();
 const extra=line([word('Wait.',10,10.15,{estimated:true})]);
 const out=mark([extra,...rows],sound(),origin);
 assert.equal(out[0],extra);
 assert.equal(out[1].words[2].cutSound,true);
 assert.equal(out[2].words[1].cutSound,true);
 rows[0].words[1].estimated=true;
 assert.equal(mark(rows,sound(),origin),rows);
});
