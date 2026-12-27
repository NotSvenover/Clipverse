'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {privacyRisk,privacyRisks,protectQuote,markPrivacy}=require('../lib/privacy-cues');
const {register,inspectTimeline,questions,answers}=require('../lib/preflight');

// Generated phrases only. No account data, recordings or production records.
const rows=(...lines)=>lines.map((text,start)=>({text,start,end:start+1}));
const words=text=>text.split(' ').map(text=>({text}));
const sample=rows('A normal introduction','The delivery code is','one two','three four','An unrelated ending');
const info={duration:5,audio:true};
const clip={id:'c',sourceId:'s',start:0,end:5,captions:sample,export:{file:'generated.mp4',revision:1},revision:1};

test('A code needs a local label. Spoken digits, groups, punctuation and Dutch speech work across cues',()=>{
 for(const cues of [
  sample,rows('The verification code','is zero 0,','double oh'),rows('Your PIN is ００-００'),
  rows('Door code?', 'Twelve thirty four.'),rows('order number 00','00'),rows('The code for the driver is','0 0 0 0'),
  rows('one two three four is my pin'),rows('Wat is je','bezorgcode?', 'Één twee','drie vier'),
  rows('De toegangscode is dubbel nul', 'nul nul'),rows('Mijn bestelnummer is 0.000'),
  rows('passcode','one two uh','three four'),rows('The code for the delivery?', 'It is one two three four'),
  rows('The last four digits of your phone number?', 'Zero zero','zero zero'),
  rows('Mijn afhaalcode is','tweeëntwintig drieëndertig'),rows('00 00 is my access code')
 ])assert.equal(privacyRisk(cues)?.kind,'code');
 const risk=privacyRisk(sample);
 assert.deepEqual([risk.start,risk.end],[1,4]);
 assert.match(risk.message,/handmatig/);
 assert.doesNotMatch(JSON.stringify(risk),/delivery|one two|three four/);
});

test('An exposure warning needs an account reference and a disclosure, even when no number is heard',()=>{
 for(const cues of [
  rows('Did I just leak my','access token?'),rows('A possible access-token','leak on stream'),
  rows('My API key is showing'),rows('Was the stream key visible?'),rows('I might have leaked my token'),
  rows('Is mijn toegangstoken','gelekt?'),rows('Mijn wachtwoord staat','in beeld'),
  rows('Did the session token get exposed?')
 ])assert.equal(privacyRisk(cues)?.kind,'disclosure');
 const parts=rows('Before that','Did I leak my','access token?','Now we play');
 const r=privacyRisk(parts);
 assert.deepEqual([r.start,r.end],[1,3]);
 assert.equal(privacyRisk(parts,{start:3,end:4}),null);
});

test('Scores, dates, prices, donations, promos and general technical conversation are not disclosures',()=>{
 for(const text of [
  'He scored 102-101 at 12:34 in the 2024 finals','The total was 12,345 dollars for the order.',
  'The score was one two three four. They won by ten.','Four four two is my favorite formation.',
  'They gifted 10000 subs, thanks for 1,000 bits!', 'Thanks for donating four thousand tokens.',
  'The donation is $12.34. Call the delivery driver.','This order is € 1.234,00.','1000 people ordered food.',
  'promo code 0000','use code 0000 for 20% off','creator code 0000','lobby code 123456',
  'The code is $1000','code is 1,000 dollars','PIN 1234 points','Your pin is 2',
  'The delivery code is not available. He donated 5000 bits.','This game leaked yesterday.',
  'The key to winning is to show up.','My key is to play defense.','My token is worth 1,000 dollars.',
  'I need an access token to use the service.','My access token is expired.','My password is safe.',
  'Show me 3000 tokens on screen.','The score is tied at 10 and the clock is ticking.',
  'Can you show me how to pin this comment?', 'Look at the pin on stream.', 'He got the pin on screen.'
 ])assert.equal(privacyRisk(rows(text)),null);
 assert.equal(privacyRisk([{text:'Your PIN',start:0,end:1},{text:'one two three four',start:6,end:7}]),null);
 assert.equal(privacyRisk([]),null);
});

test('Moving a caption boundary through a number preserves its classification, including grouped amounts',()=>{
 for(const phrase of ['one two three four','zero 0 double zero','00 0 0','twelve thirty four','een twee drie vier']){
  for(const [prefix,suffix,kind] of [
   ['your delivery code is','','code'],['your access code is','','code'],['your PIN is','','code'],
   ['the score is','points',null],['the order cost','dollars',null],['someone donated','bits',null],
   ['my promo code is','for a discount',null],['the code is','dollars',null]
  ]){
   const tokens=(prefix+' '+phrase+' '+suffix).trim().split(' ');
   for(let first=1;first<tokens.length-1;first++)for(let last=first+1;last<tokens.length;last++){
    const split=rows(tokens.slice(0,first).join(' '),tokens.slice(first,last).join(' '),tokens.slice(last).join(' '));
    assert.equal(privacyRisk(split)?.kind??null,kind);
   }
  }
 }
});

test('Aligned speech and edited captions are independent readings, never two halves of one number',()=>{
 assert.equal(privacyRisk([{text:'A normal line',words:words('delivery code 00 00')}])?.kind,'code');
 assert.equal(privacyRisk([{text:'PIN 00',words:words('PIN 00')}]),null);
 assert.equal(privacyRisk([{words:words('My verification code')},{words:words('double zero double zero')}])?.kind,'code');
 assert.equal(privacyRisks(sample.map(c=>({...c,words:words(c.text)}))).length,1);
});

test('Keep the hint and footage while hiding quotes, including a code crossing the selection edge',()=>{
 const item={start:3,end:5,peak:3.1,rank:75,quote:'three four',reason:'A reaction',quoteStatus:'manual'};
 const safe=protectQuote(item,sample);
 assert.deepEqual([safe.start,safe.end,safe.peak,safe.rank],[3,5,3.1,75]);
 assert.equal(safe.quote,'');
 assert.equal(safe.sensitive,true);
 assert.equal(safe.quoteStatus,'check');
 assert.doesNotMatch(JSON.stringify(safe),/delivery|one two|three four/);
 assert.deepEqual(protectQuote(safe,[]),safe);
 const old={...safe,privacyReview:{...safe.privacyReview,message:'three four',evidence:'one two'}};
 assert.deepEqual(protectQuote(old,[]),safe);
 assert.equal(item.quote,'three four');
 const before={start:0,end:1,quote:'A normal introduction'};
 const after={start:4,end:5,quote:'An unrelated ending'};
 assert.equal(protectQuote(before,sample),before);
 assert.equal(protectQuote(after,sample),after);
 assert.equal(protectQuote({...before,quote:'A verification code 00 00'},[]).quote,'');
});

test('Automatic titles are withheld without altering captions, independent warnings or manual titles',()=>{
 const c={...clip,autoGenerated:true,hook:'one two',title:'three four',hookAccent:'one',titleDecision:{hook:'three four'},warnings:['Keep me']};
 assert.equal(markPrivacy(c)?.kind,'code');
 assert.equal(markPrivacy(c)?.kind,'code');
 assert.equal(c.captions,sample);
 assert.equal(c.sensitive,true);
 assert.equal(c.checkBeforeUse,true);
 assert.equal(c.hookEnabled,false);
 assert.equal(c.hook,'');
 assert.equal(c.hookAccent,'');
 assert.equal(c.titleDecision,undefined);
 assert.equal(c.warnings.length,2);
 assert.equal(c.warnings[0],'Keep me');
 assert.doesNotMatch(c.title,/three four/);
 const direct={start:3,end:5,captions:[sample[3]],title:'Manual local title'};
 assert.equal(markPrivacy(direct,sample)?.kind,'code');
 assert.equal(direct.title,'Manual local title');
 const separate={...clip,segments:[{start:0,end:1},{start:4,end:5}]};
 assert.equal(markPrivacy(separate,sample),null);
 assert.equal(separate.sensitive,undefined);
});

test('Preflight projects retained exposure onto export time, including hidden subtitles and trimmed context',()=>{
 const edited={...clip,hideCaptions:true,export:{...clip.export,speed:2,sourceSegments:[{start:4,end:5},{start:2,end:4}]}};
 const report=inspectTimeline(edited,{...info,duration:1.5},[],sample);
 assert.equal(report.privacyReview,true);
 assert.deepEqual(report.findings.filter(f=>f.check==='context').map(f=>[f.start,f.end]),[[.5,1.5]]);
 assert.equal(report.cues[0].text,'An unrelated ending');
 assert.doesNotMatch(JSON.stringify(report),/one two|three four/);
 const removed=inspectTimeline({...clip,segments:[{start:0,end:1},{start:4,end:5}]},{...info,duration:2},[],sample);
 assert.ok(!removed.privacyReview);
 const spoken=inspectTimeline({...clip,captions:[]},info,[],sample);
 assert.deepEqual(spoken.findings.map(f=>[f.start,f.end]),[[1,4]]);
 const silent=inspectTimeline({...clip,captions:[]},{...info,audio:false},[],sample);
 assert.ok(!silent.privacyReview);
 const retained={...clip,captions:[],privacyReview:privacyRisk(sample),sensitive:true};
 assert.deepEqual(inspectTimeline(retained,info,[]).findings.map(f=>[f.start,f.end]),[[1,4]]);
 const trimmed=inspectTimeline({...retained,start:4,end:5},{...info,duration:1},[]);
 assert.ok(!trimmed.privacyReview);
});

test('Multiple exposures are separate. A checked privacy note needs a human explanation while unknown stays unknown',()=>{
 const multiple=rows('your PIN is double zero double zero','some other text','more unrelated text','the delivery code is 00 00');
 assert.deepEqual(privacyRisks(multiple).map(r=>[r.start,r.end]),[[0,1],[3,4]]);
 const checks=questions('youtube',5,true);
 const context={state:'checked',id:'context',note:'',start:null,end:null};
 assert.throws(()=>answers([context],checks,5),/privacycontrole/);
 assert.equal(answers([{...context,state:'unknown'}],checks,5)[0].state,'unknown');
 assert.equal(answers([{...context,note:'Beeld en geluid beluisterd en gecontroleerd.'}],checks,5)[0].state,'checked');
 assert.deepEqual(answers([context],questions('youtube',5),5),[context]);
});

test('The local review and its saved history contain no copied sensitive quote or title',async t=>{
 const DATA=await fs.mkdtemp(path.join(os.tmpdir(),'privacy-cues-'));
 t.after(()=>fs.rm(DATA,{recursive:true,force:true}));
 await fs.mkdir(path.join(DATA,'exports'));
 await fs.writeFile(path.join(DATA,'exports',clip.export.file),'synthetic bytes only');
 const c={...clip,title:'three four',hook:'one two'};
 const db={clip:[c],source:[{id:'s',transcript:sample}],preflight:[],planDraft:[{id:'plan-c-youtube',d:{caption:'My PIN is zero zero zero zero'}}]};
 const all=k=>structuredClone(db[k]||[]);
 const app={get:(_,handler)=>app.read=handler,post:(_,handler)=>app.write=handler};
 register(app,{DATA,all,get:(id,k)=>all(k).find(row=>row.id===id),save:(k,row)=>{
  assert.equal(k,'preflight');
  db.preflight.push(structuredClone(row));
 },media:{probe:async()=>info},overlay:{inspect:async()=>[]},evidence:{posts:()=>[],stamp:()=>''}});
 async function request(body){
  let result;
  await app[body?'write':'read']({params:{id:'c'},body,is:()=>true},{set(){},json:r=>{result=r}});
  assert.doesNotMatch(JSON.stringify(result),/one two|three four|zero zero|delivery code/i);
  return result;
 }
 const report=await request();
 assert.ok(report.reports.youtube.checks.find(q=>q.id==='context').privacyReview);
 assert.ok(report.reports.youtube.alerts.some(a=>a.includes('posttekst')));
 assert.equal(report.reports.instagram.draft,'');
 const saved=await request({platform:'youtube',key:report.reports.youtube.key,previousId:null,items:[]});
 assert.equal(saved.story.dialogue,'');
 assert.equal((await request()).reports.youtube.current.id,saved.id);
 assert.equal(db.preflight.length,1);
 assert.equal(c.title,'three four');
 // On a later safe cut an older, pre-upgrade record is still private.
 db.preflight.push({...saved,id:'previous',story:{...saved.story,dialogue:'The delivery code is one two three four'},
  draft:'one two',hook:'three four',channel:{title:'three four'}});
 db.planDraft=[];
 db.source[0].transcript=[];
 Object.assign(c,{captions:rows('A normal line.'),title:'Safe title',hook:'Safe title'});
 const later=await request();
 assert.ok(!later.privacyReview);
 assert.equal(later.reports.youtube.history.length,2);
 assert.equal(db.preflight[1].hook,'three four');
});
