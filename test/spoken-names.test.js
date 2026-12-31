'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {correct}=require('../lib/spoken-names');
const {timedWords,spellingChecks,captionsFor}=require('../lib/short-captions');

const group={id:'a',creator:'CORE'};
test('a contact has to be named and confirmed nearby, a reporting verb stays a verb',()=>{
 const source={...group,platform:'Twitch',creator:'Lacy'};
 const at=(s,t)=>{const a=cue(t);return {...a,start:s+1,end:s+a.end,quality:.9,
  words:a.words.map(w=>({...w,start:s+w.start,end:s+w.end}))}};
 const call=at(10,"I'll call Said then."),voice=at(14,'FaceTime Saeed.'),reply=at(16,'Ready to call Said using FaceTime?');
 const before=at(5,'Ron said I had to walk Pepper.'),why=at(22,'Wait if Said walked her why should I go?');
 const captions=[before,call,why,at(80,'Said already knew.')];
 const original=structuredClone(captions),rows=correct(captions,[voice,reply],source);
 assert.deepEqual(rows.map(c=>c.text),[before.text,"I'll call Saeed then.",'Wait if Saeed walked her why should I go?',captions[3].text]);
 assert.deepEqual(captions,original);
 assert.deepEqual(rows[1].words.map(w=>w.start),call.words.map(w=>w.start));
 for(const ctx of [[voice],[reply],[voice,{...reply,private:true}],[voice,{...reply,sourceId:'b'}],[{...voice,manual:true},reply]])
  assert.deepEqual(correct(captions,ctx,source),original);
 const name=at(44,'I tell Laze I am leaving.');
 assert.deepEqual(correct([name],[at(2,'Hey, Laze!')],source),[name]);
 assert.equal(correct([name],[at(2,'Hey, Laze!'),at(22,'Yo, Laze.')],source)[0].text,'I tell Laz I am leaving.');
});
const context=['Marlon called.','Find Lacey now.','Where is Lacey?', 'Jason went left.',
 'I saw Jason.','Jason the weed!'].map(text=>({text}));
function cue(text){
 const words=text.split(' ').map((text,i)=>({text,start:1+i*.25,end:1+i*.25+.2}));
 return {text,words,start:1,end:words.at(-1).end,language:'en',timing:'aligned'};
}
const lines=(text,source=group,rows=context)=>correct([cue(text)],rows,source)[0].text;
test('a short restart is scoped to the repeated line and leaves the source clock intact',()=>{
 const text="I one more, I'm not addicted, I swear.";
 const src={id:'a',creator:'Jynxzi',platform:'Twitch'};
 const clips=[cue('One more.'),cue(text),cue('One more.')];
 clips[1].words[0].end=1.12;
 const corrected=correct(clips,[],src);
 assert.equal(corrected[1].words[0].text,'Aight,');
 assert.equal(corrected[1].words[0].end,1.12);
 assert.equal(correct(clips.slice(1),[],src)[0].text,text);
 assert.equal(clips[1].text,text);
});

test('direct address needs distinct chat evidence and no competing Chad in the same broadcast',()=>{
 const text="Chad, I'm gonna be honest, I stole that from a movie.";
 const src={id:'a',creator:'Jynxzi',platform:'Twitch'};
 const rows=[cue('Yo, chat, relax.'),cue('Hey chat, step aside.'),cue(text)];
 const out=correct([rows[2]],rows,src)[0];
 assert.equal(out.text,text.replace('Chad','Chat'));
 assert.deepEqual(out.words[0],{...rows[2].words[0],text:'Chat,'});
 assert.equal(lines(text,src,[...rows,cue('Chad won.')]),text);
 assert.equal(lines(text,src,[rows[0],rows[0],rows[2]]),text);
 assert.equal(lines(text,{...src,title:'With Chad'},rows),text);
 assert.equal(lines(text,group,rows),text);
});

test('a direct question to the verified channel host can supply the spelling, not a homophone elsewhere',()=>{
 const source={creator:'@Jynxzi'},text='Hey Jinxie, how do you rank these players?';
 assert.equal(lines(text,source),'Hey Jynxzi, how do you rank these players?');
 assert.equal(lines(text,group),text);
 assert.equal(lines(text,{...source,title:'Playing with Jinxie'}),text);
 assert.equal(lines('Is your cat Jinxie?',source),'Is your cat Jinxie?');
 const manual={...cue(text),manual:true};
 assert.equal(correct([manual],[],source)[0],manual);
 const original={...cue(text),timing:'duration',quality:.96};
 original.words[0].estimated=true;
 original.words[1].checkText=true;
 const proposal=correct([original],[],source)[0];
 assert.equal(proposal.text,'Hey Jynxzi, how do you rank these players?');
 assert.deepEqual(proposal.words[0],original.words[0]);
 assert.deepEqual(proposal.words[1],{...original.words[1],text:'Jynxzi,'});
 original.words[1].estimated=true;
 assert.equal(correct([original],[],source)[0],original);
});

test('requires a source spelling or corroboration from this group recording',()=>{
 for(const text of ['Hey Lazy!', 'I saw Marlin.', 'Jason Dewey.']){
  assert.equal(lines(text,{creator:'A different channel'}),text);
  assert.equal(lines(text,group,[]),text);
  assert.equal(lines(text,group,context.map(r=>({...r,sourceId:'b'}))),text);
  assert.equal(lines(text,group,context.map(r=>({...r,sensitive:true}))),text);
 }
 assert.equal(lines('Hey Lazy!',group,[context[1],context[1]]),'Hey Lazy!');
 assert.equal(lines('Hey Lazy!',{creator:'@LacyHimself'},[]),'Hey Lacy!');
 assert.equal(lines('I saw Marlin.',{title:'Marlon wins again'},[]),'I saw Marlon.');
 assert.equal(lines('Jason Dewey!',{creator:'JasonTheWeen'},[]),'JasonTheWeen!');
 assert.equal(lines('Jason Dewey!',group,context.slice(0,-1)),'Jason Dewey!');
});

test('ordinary adjectives, other people, fish and conflicting spellings are left alone',()=>{
 for(const text of ['He is lazy.', 'You are so Lazy!', 'Find lazy people.', 'Lazy dog.',
   'We found a marlin.', 'I caught Marlin.', 'Blue Marlin is a fish.', 'Meet Jason.', 'Lacey Jones joined.',
   'She went to Arlon.', 'It is lazy.', 'Who said Dewey?', 'Jason, Dewey?']){
  assert.equal(lines(text),text);
 }
 for(const [text,title] of [['Find lazy!','Lacy and Lacey'],['Hey Marlin!','Marlon vs Marlin'],
   ['Jason Dewey!','Interview with Jason Dewey']])assert.equal(lines(text,{...group,title}),text);
});

test('personal address, objects and possessives preserve punctuation, word clocks and checks',()=>{
 const c=cue('Hey, Lacey, ask Marlin.');
 c.words[0].checkText=true;
 c.words[1].emphasis=true;
 c.words[3].checkText=true;
 const input=[c,cue('Other text.')],before=structuredClone(input);
 const output=correct(input,context,group);
 assert.deepEqual(input,before);
 assert.equal(output[0].text,'Hey, Lacy, ask Marlon.');
 assert.equal(output[0].words[1].emphasis,true);
 assert.deepEqual(output[0].words.map(w=>[w.start,w.end]),c.words.map(w=>[w.start,w.end]));
 assert.equal(output[1],input[1]);
 assert.deepEqual(spellingChecks(output,[{start:0,end:10}]).map(w=>w.j),[0,3]);
 assert.deepEqual(correct(output,context,group),output);
 assert.equal(lines('Can we find lazy?'),'Can we find Lacy?');
 assert.equal(lines('Where is Lazy?'),'Where is Lacy?');
 assert.equal(lines('That was “Lacey’s” idea.'),'That was “Lacy’s” idea.');
 assert.equal(lines('Marlin, did you win?'),'Marlon, did you win?');
});

test('CLAUGH focus keeps the original unflagged word highlight and its exact timing',()=>{
 const clip={start:0,end:4,captionStyle:'claugh',captionFlow:'focus',emphasis:true};
 const render=captions=>captionsFor({...clip,captions}).preview;
 const input=[cue('Hey Lazy!')];
 const output=render(correct(input,context,group));
 assert.deepEqual(output,render(input).map(q=>({...q,text:q.text.replace('LAZY','LACY')})));
 const active=output.filter(q=>q.text.includes('&}LACY!'));
 assert.deepEqual(active.map(q=>[q.from,q.to]),[[1.25,1.45]]);
});

test('a split handle occupies only its original span, with neighbouring highlights unchanged',()=>{
 const c=cue('Ask Jason Dewey, please.');
 c.words[1].breakBefore=true;
 c.words[2].checkText=true;
 const before=structuredClone(c);
 const [out]=correct([c],context,group);
 assert.deepEqual(c,before);
 assert.equal(out.text,'Ask JasonTheWeen, please.');
 assert.deepEqual(timedWords(out),[c.words[0],{...c.words[1],text:'JasonTheWeen,',end:c.words[2].end,checkText:true},c.words[3]]);
 assert.equal(out.timing,c.timing);
 assert.equal(out.start,c.start);
 assert.equal(out.end,c.end);
});

test('a clipped pronoun and partial name need a short fragment, a flagged ending and a perception verb',()=>{
 const c=cue('We saw him Arlon!');
 const apply=()=>correct([c],context,group)[0];
 c.words[3].checkText=true;
 assert.equal(apply(),c);
 c.words[2].end=c.words[2].start+.09;
 c.words[3].checkText=false;
 assert.equal(apply(),c);
 c.words[3].checkText=true;
 const out=apply();
 assert.equal(out.text,'We saw Marlon!');
 assert.deepEqual(out.words.at(-1),{...c.words[3],text:'Marlon!',start:c.words[2].start});
 c.words[1].text='told';
 c.text='We told him Arlon!';
 assert.equal(apply(),c);
});

test('never join over pauses, speaker changes, emphasis or line breaks',()=>{
 for(const change of [{breakBefore:true},{emphasis:false},{speaker:'other'},{start:1.55,end:1.85}]){
  const c=cue('Jason Dewey?');
  Object.assign(c.words[1],change);
  c.end=c.words[1].end;
  assert.equal(correct([c],context,group)[0],c);
 }
});

test('manual, protected, foreign, malformed and untimed captions survive unchanged',()=>{
 const rows=[{manual:true},{timing:'manual'},{locked:true},{locks:{captions:true}},{language:'nl'},
  {blocked:true},{sensitive:true},{privacyReview:true},{translated:true},{sourceId:'b'},{words:undefined},
  {words:[null]},{text:'I saw Marlin?'},{timing:'estimated'}].map(flags=>({...cue('I saw Marlin.'),...flags}));
 for(const flags of [{manual:true},{estimated:true},{locked:true},{cutSound:true},{start:2}]){
  const c=cue('Hey Lazy!');
  Object.assign(c.words[0],flags);
  rows.push(c);
 }
 const before=structuredClone(rows);
 assert.deepEqual(correct(rows,context,group),before);
 assert.deepEqual(correct(rows,context,undefined),before);
 assert.equal(correct(rows,context,{...group,locks:{captions:true}}),rows);
});
