'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {apply,recommend}=require('../lib/scene-hook');

const cut=(...lines)=>({preset:'viral-streamer',start:100,end:100+lines.length*3,
 captions:lines.map((text,i)=>({text,start:100+i*3,end:102+i*3}))});
const trick=()=>cut('Pick a card.','Shuffle the deck.','That’s my card!','No way!');

test('a later reveal can support a question without naming the card or the speaker',()=>{
 const clip={...trick(),hook:'Quackity revealed the ace',titleTint:'claugh'};
 clip.captions[2].text='The ace of clubs, that’s my card!';
 apply(clip);
 assert.equal(clip.titleMode,'auto');
 assert.equal(clip.hookEnabled,true);
 assert.equal(clip.hook,'Can they find the chosen card?');
 assert.equal(clip.titleDecision.hookAccent,clip.hookAccent);
 assert.equal(clip.titleTint,'claugh');
 assert.ok(clip.titleDecision.reason);
});
test('an opening that already asks the question does not need another title',()=>{
 const clip=cut('How many hemispheres are there?','Only two.','There are four!');
 apply(clip);
 assert.equal(clip.hookEnabled,false);
 assert.equal(clip.titleDecision.code,'duplicate');
 assert.equal(clip.hook,'');
});
test('first three seconds start at the actual cut, including silence and late words',()=>{
 const clip=trick();
 clip.start=97;
 assert.equal(recommend(clip).code,'opening');
 clip.start=100;
 clip.captions[0].words=[{start:100,text:'Pick'},{start:103,text:'a card'}];
 assert.equal(recommend(clip).enabled,false);
 clip.captions[0].words[1].start=102;
 assert.equal(recommend(clip).enabled,true);
});
test('no spoiler from a late LEGO reference or a misleading working title',()=>{
 const clip={...cut('Look at him.','What do you mean?','That LEGO brick!'),hook:'Ron builds LEGO'};
 apply(clip);
 assert.equal(clip.titleDecision.skip,true);
 assert.equal(clip.hook,'');
});
test('wrong ending, unresolved question, missing evidence and a different middle beat veto the title',()=>{
 assert.equal(recommend(cut('Which hemisphere?','Only two.','There are four!','Let’s buy shoes.')).code,'drift');
 assert.equal(recommend(cut('Pick a card.','Shuffle the deck.','Is that your card?')).code,'payoff');
 assert.equal(recommend({...trick(),narrative:{warnings:['Controleer beeld.']}}).code,'review');
 const clip=cut('Pick a card.','The deck is ready.','New football rules.','That’s my card!');
 assert.equal(recommend(clip).code,'drift');
 for(const start of [106,120]){
  clip.narrative={beats:[{role:'turn',start,end:start+2}]};
  assert.equal(recommend(clip).code,'drift');
 }
});
test('withhold the actual price, avoid redundant stakes and reject a new round',()=>{
 assert.equal(recommend(cut('I bought a guitar.','What was the price?','I paid $500.')).hook,'What did the guitar cost?');
 assert.equal(recommend(cut('I bought a guitar for $500.','What was the price?','I paid $500.')).enabled,false);
 assert.equal(recommend(cut('Pick a card.','Next round, new deck.','That’s my card!')).enabled,false);
});
test('the preview carries the approved title for the entire story or omits it completely',()=>{
 const {captionsFor}=require('../lib/short-captions');
 const {presetSettings}=require('../lib/short-presets');
 const clip={...presetSettings('viral-streamer'),...trick(),layout:'camera'};
 const rows=()=>captionsFor(clip).preview.filter(c=>c.style==='Headline');
 apply(clip);
 assert.ok(rows().length);
 assert.ok(rows().every(c=>c.from===0&&c.to===clip.end-clip.start));
 assert.ok(rows().every(c=>c.text.includes('Segoe UI Semibold')&&c.text.includes('FFFFFF')&&!c.text.includes('6A7CFE')));
 clip.captions.pop();
 clip.captions.pop();
 apply(clip);
 assert.equal(rows().length,0);
});
test('use explicit target stakes instead of final scores or an invented prize',()=>{
 const clip=cut('Last round.','You have to win three rounds.','They lost.');
 assert.equal(recommend(clip).hook,'Can they win three rounds?');
 clip.captions[1].text='You don’t have to win three rounds.';
 assert.equal(recommend(clip).enabled,false);
 assert.equal(recommend(cut('Tell me a joke.','Make me laugh and win $400!','You laughed.')).hook,'A joke for $400?');
 assert.equal(recommend(cut('Tell me a joke.','Make me laugh and win $4,000!','You laughed.')).enabled,false);
});
test('manual visibility, title, accents and emoji survive a recut',()=>{
 for(const titleMode of ['on','off']){
  const clip={...trick(),titleMode,hook:'Mijn titel 😂',hookAccent:'-'};
  apply(clip);
  clip.captions=[];
  apply(clip);
  assert.equal(clip.hookEnabled,titleMode==='on');
  assert.equal(clip.hook,'Mijn titel 😂');
  assert.equal(clip.hookAccent,'-');
 }
 const legacy={...trick(),hookEnabled:false,hook:'Old title'};
 apply(legacy);
 assert.equal(legacy.hookEnabled,false);
 assert.equal(legacy.hook,'Old title');
});
test('auto preserves matching accents and emoji, then reconsiders shortened footage',()=>{
 const clip={...trick(),hook:'Can they find the chosen card? 😂',hookAccent:'-'};
 apply(clip);
 assert.equal(clip.hook,'Can they find the chosen card? 😂');
 assert.equal(clip.hookAccent,'-');
 clip.end=106;
 apply(clip);
 assert.equal(clip.hookEnabled,false);
 assert.equal(clip.titleDecision.code,'payoff');
});
