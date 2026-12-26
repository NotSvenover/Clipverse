'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {selected,propose,hashtags}=require('../public/publication-copy');
const {suggest,createPlanner}=require('../lib/planner');
const setup=['Jarvis, can you put this text on screen?','Make the size bigger.','Fix it.','Go back!'];
const scene=(lines=setup)=>({start:0,end:lines.length,preset:'viral-streamer',
 captions:lines.map((text,i)=>({text,start:i,end:i+1}))});
const source={creator:'Lacy',name:'I tested AI for one day',transcriptJobId:'latest'};
const planner=createPlanner({get:(id,kind)=>kind==='source'?source:undefined,all:()=>[]});

test('TikTok uses a short situation and separate topics, Shorts uses a concrete title',()=>{
 const c=scene(),tt=planner.suggestions(c,'tiktok'),yt=planner.suggestions(c,'youtube');
 assert.equal(tt.values.caption,'Lacy let AI control his stream 💀');
 assert.equal(tt.values.hashtags,'#Lacy #Jarvis #CLAUGH #fyp');
 assert.equal(tt.values.hook,'');
 assert.ok(tt.options.some(v=>v.label==='Andere invalshoek'));
 assert.match(yt.values.title,/Lacy.*stream.*AI/);
 assert.equal(yt.values.hashtags,'#Lacy #Jarvis #Shorts');
 assert.equal(yt.values.tags,'Lacy, Jarvis');
 assert.ok(!('caption' in yt.values||'hook' in yt.values||'title' in tt.values));
 for(const r of [tt,yt]){
  assert.equal(r.values.privacy,'');
  assert.equal(r.values.paid,undefined);
  assert.equal(r.values.route,undefined);
  assert.ok(!('options' in r.values||'lines' in r));
 }
 assert.notEqual(planner.suggestions(c,'tiktok',null,1).values.caption,tt.values.caption);
 assert.deepEqual(planner.suggestions(c,'tiktok',null,1,'nl').values.caption,'van “fix it” naar “GO BACK” 😭');
});

test('the first-person AI source by itself is insufficient and a channel credit cannot identify the operator',()=>{
 const c=scene();
 for(const s of [{creator:'Lacy'},{creator:'Lacy',name:'I tested AI.mp4'}, {creator:'Unknown',name:source.name}]){
  assert.doesNotMatch(propose(c,s).values.caption,/Lacy|Unknown/);
 }
 assert.equal(propose(c,{creator:'Lacy'}).values.caption,'letting AI control the stream 💀');
 c.captions[0].speaker='Lacy';
 assert.equal(propose(c,{creator:'Lacy'}).values.caption,'Lacy let AI control his stream 💀');
 c.segments=[{start:0,end:3}];
 assert.doesNotMatch(propose(c,source).values.caption,/control his stream/);
 c.segments=[{start:3,end:4},{start:0,end:3}];
 assert.deepEqual(selected(c),[setup[3],...setup.slice(0,3)]);
 assert.doesNotMatch(propose(c,source).values.caption,/control his stream/);
 assert.equal(propose({...scene(),hook:'Lacy let AI control his stream!'},source).values.caption,'from “fix it” to “GO BACK” 😭');
});

test('word-level trim excludes both handles, rejects guessed timing or stale text',()=>{
 const cue={start:0,end:5,text:'secret Where did it go? private',timing:'aligned',
  words:['secret','Where','did','it','go?','private'].map((text,i)=>({text,start:i*.8,end:(i+1)*.8}))};
 const c={segments:[{start:.75,end:4.15}],captions:[cue]};
 assert.deepEqual(selected(c),['Where did it go?']);
 assert.equal(suggest(c).values.caption,'“Where did it go?”');
 assert.equal(suggest(c).options.tiktok.length,1);
 cue.timing='estimated';
 assert.equal(suggest(c).missing,true);
 cue.timing='aligned';cue.text='I corrected the entire sentence.';
 assert.deepEqual(selected(c),[]);
 cue.words=undefined;assert.deepEqual(selected(c),[]);
});

test('a different analysis job is not spliced in, and previews do not mutate a source record',()=>{
 const orig=Object.freeze({...source,transcript:[{start:1,end:3,text:'A private upload outside this analysis.'}]});
 const pl=createPlanner({get:(id,k)=>k==='source'?orig:undefined,all:()=>[
  {jobId:'old',sourceId:'a',segments:[{start:2,end:3,text:'She solved the Rubik’s cube.'}]},
  {jobId:'old',sourceId:'b',segments:[{start:2,end:3,text:'Other source leak.'}]}
 ]});
 const r=pl.suggestions({analysisJobId:'old',sourceId:'a',start:0,end:5},'tiktok');
 assert.equal(r.values.caption,'“She solved the Rubik’s cube.”');
 assert.doesNotMatch(JSON.stringify(r),/private upload|Other source/);
 assert.match(orig.transcript[0].text,/private upload/);
});

test('avoid unsupported filler, a trailing fragment, web links, comments prompts and ungrounded claims',()=>{
 for(const line of ['Oh my god!','And then the...','where it belongs','I was actually planning to',
  'go to www.test.example', 'Subscribe for a million!', 'What do you think?', 'He cheated at chess.',
  'Contact @anotheruser today.', 'Follow me for more.', 'Guys, what?', 'Did you catch this?',
  'Wait wait wait wait wait!']){
  const r=suggest({...scene([line]),title:'do-not-copy.mp4'});
  assert.equal(r.missing,true,line);
  assert.equal(r.values.caption,'');
  assert.equal(r.values.title,'');
 }
 assert.equal(hashtags('youtube','#shorts #fyp #CLAUGH #Fortnite #Shorts'),'#Fortnite #Shorts');
 assert.equal(hashtags('tiktok','#fyp #CLAUGH #Shorts #fyp'),'#CLAUGH #fyp');
});

test('avoid selecting other lines from a scene with threats or private data',()=>{
 for(const cue of ['Call my phone number.','My address is here.','If you value your life.','123-456-7890']){
  const r=propose(scene([...setup,cue]),source);
  assert.equal(r.review,true);assert.equal(r.values.caption,'');assert.equal(r.values.title,'');
  assert.deepEqual(r.options,{tiktok:[],youtube:[]});
 }
});

test('preserve identities, amounts and objects across different kinds of stories',()=>{
 const cases=[
  [['Kai Cenat and AMP share a mansion.','A neighbor got them kicked out.','They bought every house around it.'],/Why Kai Cenat and AMP bought/,/neighbors/],
  [['Take a card!','I do not have a deck of cards.','You broke your camera?'],/without a deck/,/missing/],
  [['These gingerbread men look good.','You’ve beheaded him.'],/gingerbread/,/cookie/],
  [['A straw has one hole.','No, two holes.','Think of a tunnel.'],/straw/,/tunnel/],
  [['Why reload with 26 bullets?','26 bullets should be enough!'],/26 bullets/,/26 bullets/],
  [['Is it worth 42 grand?','That was 42 grand!'],/42 grand/,/42 grand/],
  [['Learn how to drive!','I wasn’t even driving!'],/passenger/,/passenger/],
  [['Do you know the birthday?','Prove it.','Tell me their birthdays.'],/birthday/,/prove/]
 ];
 for(const [input,title,caption] of cases){
  const r=propose(scene(input));
  assert.match(r.values.title,title);
  assert.match(r.values.caption,caption);
  assert.equal(r.options.tiktok[0].label,'Reactie op het moment');
  assert.notEqual(propose(scene(input.slice(0,-1))).options.tiktok[0]?.label,'Reactie op het moment');
 }
});
