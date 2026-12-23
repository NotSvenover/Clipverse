const assert=require('node:assert/strict');
const test=require('node:test');
const {contextualize}=require('../lib/live-context');
const row=(start,text)=>({start,end:start+1,text});
const clip={start:72,peak:77,end:85};
const cues=[row(33,'You could sign this.'),row(48,'Can I get a photo?'),row(72,'They taking a picture with you?'),row(77,'What the hell?'),row(81,'When I go to sign it')];
test('recover both earlier requests and preserve the reaction',()=>{
 const c=contextualize(clip,cues);
 assert.equal(c.captions[0].start,33);
 assert.equal(c.end,85);
 assert.equal(c.segments,undefined);
 assert.equal(contextualize(clip,cues.slice(2)),null);
 assert.equal(contextualize(clip,[...cues.slice(0,2),row(51,'Next clip'),...cues.slice(2)]),null);
 assert.equal(contextualize(clip,[row(-14,'Can you sign it?'),...cues.slice(2)]),null);
});
test('only remove still quiet pauses before the peak',()=>{
 const audio=Array(90).fill(0),motion=audio.slice();
 motion[40]=.4;audio[54]=.5;
 assert.equal(contextualize(clip,cues,audio,motion).segments,undefined);
 motion[40]=0;
 const c=contextualize(clip,cues,audio,motion);
 assert.equal(c.segments.length,2);
 assert.equal(c.segments[1].end,85);
 assert.ok(c.segments[1].start<48);
});
test('independent openings do not take context from another scene',()=>{
 assert.equal(contextualize(clip,[...cues.slice(0,2),row(72,'I have a card trick.'),row(77,'Hello?')]),clip);
});
