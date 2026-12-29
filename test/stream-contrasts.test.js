'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {scan}=require('../lib/reveal-stories');
const {correct}=require('../lib/spoken-names');
const source={id:'video',creator:'PlayerOne',media:{width:1920,height:1080,duration:412,audio:true}};
const options={preset:'viral-streamer',range:'story',asr:true,selection:'auto',storyMix:true,language:'en',threshold:58};
function rows(...lines){
 return lines.map((text,i)=>{
  const words=text.split(' '),start=120+2*i;
  return {start,end:start+1.9,text,quality:.9,language:'en',timing:'aligned',
   words:words.map((text,j)=>({text,start:start+j*1.8/words.length,end:start+(j+1)*1.8/words.length}))};
 });
}
const rate=()=>rows('Viper should be removed.','I honestly hate her.','Watch this.','I need some water.',
 'You can just hold a corner with Viper.','There is no other way to win.','I hate her.','But obviously she is top tier.');
const label=()=>rows('Everybody is saying check the scoreboard.','Let me look.','Hold on.',
 'What is on the scoreboard?','We earned 160 points.','The scoreboard originally said we earned 460 points.',
 'Are you saying we lost 300 points?','We had 460 points!','On to the next thing.');
const run=(lines,extra={})=>scan(lines,{source,options,...extra});
test('a brief milestone needs matching values, an attempted save and a confirmed loss',()=>{
 const milestone=()=>rows('We finally hit','nine hundred points','after three months.',
  'Can we please draw?', 'Come on.', 'I need 900 points.', 'Come on!',
  'We sent the offer.', 'Will they take the draw?', 'You lost.', 'There goes 900 points.', 'We held it for ten seconds!');
 const [p]=run(milestone());
 assert.equal(p.kind,'lost-milestone');
 assert.equal(p.captions.at(-1).text,'We held it for ten seconds!');
 assert.equal(p.captions.some(c=>c.text==='Come on!'),false);
 for(const [i,t] of [[1,'eight hundred points'],[2,'yesterday.'],[7,'Maybe later.'],[9,'You won.'],[11,'Next item.']]){
  const tmp=milestone();tmp[i].text=t;assert.equal(run(tmp).length,0,t);
 }
});
test('a solo versus team story retains the two grades and their explanation',()=>{
 const pair=()=>rows('Your randoms in solo queue are not ready.','Try playing Viper.',
  'I have a clip somewhere.','With friends Viper is S tier.','In solo queue she is F tier.',
  'Let me explain.','You are playing Viper in solo queue.','Your teammates never help you.');
 const [p]=run(pair());
 assert.equal(p.kind,'solo-vs-team');
 assert.equal(p.segments.length,3);
 assert.equal(p.captions.at(-1).text,'Your teammates never help you.');
 for(const [i,t] of [[3,'With friends Sage is S tier.'],[4,'In solo queue she is S tier.'],[7,'Great.'],[2,'Next up.']]){
  const tmp=pair();tmp[i].text=t;assert.equal(run(tmp).length,0,t);
 }
});
test('a disputed rating needs an explanation referring back to the same subject and an opposite verdict',()=>{
 const r=rate(),[p]=run(r);
 assert.equal(p.kind,'reluctant-rating');
 assert.equal(p.segments.length,2);
 assert.equal(p.captions.at(-1).text,r.at(-1).text);
 assert(!p.captions.some(c=>c.text.includes('water')));
 for(const [i,t] of [[4,'You can just hold a corner with Lisa.'],[6,'It was a good day.'],[7,'But she is not top tier.'],[7,'But Lisa is top tier.'],[3,'Moving on.']]){
  const altered=rate();altered[i].text=t;assert.equal(run(altered).length,0,t);
 }
});
test('two readings, a matching numerical correction and a chat cue form one story',()=>{
 const r=label(),[p]=run(r);
 assert.equal(p.kind,'changed-label');
 assert.equal(p.segments.length,2);
 assert.equal(p.peak,r[5].start);
 assert.equal(p.captions.at(-1).text,r[7].text);
 assert.equal(run(r,{used:[p]}).length,0);
 assert.equal(run(r,{insets:new Set([r[4].start])}).length,0);
 for(const [i,t] of [[4,'We earned 460 points.'],[6,'Are you saying we lost 50 points?'],[0,'I like the scoreboard.'],[2,'Next player.']]){
  const altered=label();altered[i].text=t;assert.equal(run(altered).length,0,t);
 }
 const locked=label();locked[2].manual=true;assert.equal(run(locked).length,0);
});
test('a complete correction lands before a delayed progress recap but keeps a real reply',()=>{
 function tail(text,delay){
  const q=label().slice(0,8);
  q[7].start+=delay;q[7].end+=delay;q[7].text=text;
  const tokens=text.split(' '),step=1.8/tokens.length;
  q[7].words=tokens.map((text,j)=>({text,start:q[7].start+step*j,end:q[7].start+step*(j+1)}));
  return q;
 }
 const r=tail("I'm two wins away from 460.",.8);
 const [cut]=run(r);
 assert.equal(cut.captions.at(-1).text,r[6].text);
 assert.equal(cut.end,r[6].end+.3);
 assert.equal(cut.segments.at(-1).end,cut.end);
 for(const [text,delay] of [["I'm two wins away from 460.",0],["We were two wins away from 460 but now we're done.",.8],["No, they gave us 460.",.8]]){
  const q=tail(text,delay);
  assert.equal(run(q)[0].captions.at(-1).text,text);
 }
});
test('stream spelling needs corroboration. Keep provenance, word times and protected edits',()=>{
 const transcript=rows("What's the title, High Vise?",'Hi Vice, really?','Can I reach 320 low in chess?','I would D rank 100 Elo?');
 const input=structuredClone(transcript);
 transcript[1].words[0].estimated=true;
 transcript[1].words[1].checkText=true;
 const fix=correct(transcript,transcript,{...source,creator:'Jynxzi'});
 assert.equal(fix[0].text,"What's the title, HiVise?");
 assert.equal(fix[1].text,'HiVise, really?');
 assert.equal(fix[1].words[0].estimated,true);
 assert.equal(fix[1].words[0].checkText,true);
 assert.equal(fix[1].words[0].end,input[1].words[1].end);
 assert.equal(fix[2].text,'Can I reach 320 Elo in chess?');
 assert.equal(fix[3].text,'I would derank 100 Elo?');
 assert.deepEqual(transcript[0],input[0]);
 assert.equal(correct(transcript,transcript,source)[0],transcript[0]);
 assert.deepEqual(correct(transcript.slice(0,3),transcript,source),transcript.slice(0,3));
 transcript[2].manual=true;
 assert.equal(correct(transcript,transcript,source)[2],transcript[2]);
});
