'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {register,questions,answers,inspectTimeline,comparisons,channelReview}=require('../lib/preflight');
const media=require('../lib/media');
const info={duration:4,width:360,height:640,audio:true};
const clip={id:'c',sourceId:'s',start:10,end:14,revision:1,export:{file:'clip-c-1.mp4',revision:1}};
async function fixture(t,real=false){
 const DATA=await fs.mkdtemp(path.join(os.tmpdir(),'preflight-'));
 t.after(()=>fs.rm(DATA,{recursive:true,force:true}));
 await fs.mkdir(path.join(DATA,'exports'));
 const file=path.join(DATA,'exports',clip.export.file);
 if(real)await media.run(['-f','lavfi','-i','testsrc2=s=180x320:r=24','-f','lavfi','-i','anullsrc=r=16000:cl=mono','-t','4','-c:v','libx264','-c:a','aac',file],undefined,undefined,undefined,undefined,true);
 else await fs.writeFile(file,'synthetic');
 const db={clip:[structuredClone(clip)],source:[{id:'s',creator:'Artist'}],preflight:[],evidence:[],submission:[],planDraft:[]};
 const handlers={};
 const app={get:(url,fn)=>handlers.get=fn,post:(url,fn)=>handlers.post=fn};
 const all=k=>structuredClone(db[k]||[]);
 register(app,{DATA,get:(id,kind)=>all(kind).find(r=>r.id===id),all,save:(kind,row)=>{
  assert.equal(kind,'preflight');
  db.preflight.push(structuredClone(row));
 },media:real?media:{probe:async()=>info},overlay:real?undefined:{inspect:async()=>['Mogelijk watermerk rond 2 s (links, boven).']}});
 async function request(body,code=200){
  let result,status=200;
  await handlers[body?'post':'get']({params:{id:'c'},body,is:()=>true},{set(){},status(s){status=s;return this},json(r){result=r}});
  assert.equal(status,code,result?.error);
  return result;
 }
 return {request,db,file};
}
test('Twitch provenance maps exported cuts from the verified source origin without changing the saved review',async t=>{
 const {request,db}=await fixture(t);
 const s=db.source[0];
 const vod='2971388893',scan={start:310,end:315},version=require('../lib/archive').version;
 const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'origin-'));
 t.after(()=>fs.rm(tmp,{recursive:true,force:true}));
 s.file=path.join(tmp,'source.mp4');
 await fs.writeFile(s.file,'source');
 s.sha256='b'.repeat(64);
 s.media={duration:20};
 s.platform='Twitch';
 s.radar={version,vod,origin:300.25,mediaEnd:320.25,scan,identity:require('../lib/archive-file').identity(await fs.stat(s.file),s.sha256)};
 db.clip[0].export.sourceSegments=[{start:12,end:14},{start:3,end:5}];
 const first=await request();
 assert.equal(first.twitchCuts,undefined);
 db['archive-search']=[{id:'archive-v2-'+vod,vod,entries:[{sourceId:s.id,version,scan,sha256:s.sha256}]}];
 const second=await request();
 assert.deepEqual(second.twitchCuts,{vod,ranges:[{start:312.25,end:314.25},{start:303.25,end:305.25}]});
 assert.equal(second.reports.tiktok.key,first.reports.tiktok.key);
 await fs.appendFile(s.file,'replaced');
 assert.equal((await request()).twitchCuts,undefined);
});
test('archived delivery hints invalidate a stale comparison but never replace signed evidence or transfer between platforms',async t=>{
 const {request,db}=await fixture(t);
 const publishedAt='2026-02-11T08:12:00.000Z';
 db.evidence.push({id:'ev',platform:'tiktok',video:'id',publishedAt,withoutExport:true,snapshots:[{visibility:'public'}]});
 db.post5=[{platform:'tiktok',video:'id',clip:'old',published:Date.parse(publishedAt),views:4}];
 db.clip.push({id:'old',sourceId:'s',start:10,end:15,revision:1,export:{revision:1,media:{duration:5},sourceSegments:[{start:10,end:15}]},
  title:'Do not echo this draft',captions:[{start:10,end:15,text:'lost luggage at the main terminal'}]});
 const before=structuredClone(db),first=await request();
 const {tiktok,youtube,instagram}=first.reports;
 assert.equal(tiktok.channel.compared,0);
 assert.equal(tiktok.channel.total,0);
 assert.equal(tiktok.channel.archive.inspected,1);
 assert.equal(tiktok.channel.archive.possible.length,1);
 assert.equal(tiktok.channel.archive.possible[0].seconds,4);
 assert.ok(tiktok.alerts.some(a=>a.includes('eerder gebruikt')));
 assert.doesNotMatch(JSON.stringify(first),/lost luggage|Do not echo/);
 assert.equal(youtube.channel.archive,undefined);
 assert.equal(instagram.channel.archive,undefined);
 assert.deepEqual(db,before);
 const receipt=await request({key:tiktok.key,platform:'tiktok',previousId:null,items:[]});
 assert.deepEqual(receipt.channel.archive,tiktok.channel.archive);
 assert.deepEqual(db.evidence,before.evidence);
 db.post5[0].clip='missing';
 const second=await request();
 assert.equal(second.reports.tiktok.channel.archive.inspected,0);
 assert.equal(second.reports.tiktok.current,null);
 assert.equal(second.reports.youtube.key,youtube.key);
 await request({key:tiktok.key,platform:'tiktok',previousId:receipt.id,items:[]},409);
 assert.equal(db.preflight.length,1);
});
test('Real MP4 probe, overlay inspection and local notes round trip without social writes',async t=>{
 const {request,db}=await fixture(t,true);
 db.source[0].media={width:1920,height:1080};
 const report=await request();
 assert.equal(report.info.width,180);
 assert.match(report.publicationIssue,/MP4.*180 × 320/);
 assert.ok(report.findings.some(f=>f.check==='overlay'&&f.text===report.publicationIssue));
 assert.equal(report.info.audio,true);
 assert.equal(report.sound.silent,true);
 assert.equal(report.sound.peak,null);
 assert.ok(report.findings.some(f=>f.check==='audio'&&f.text.includes('volledig stil')));
 assert.match(report.hash,/^[a-f0-9]{64}$/);
 const body={platform:'tiktok',key:report.reports.tiktok.key,previousId:null,
  items:[{id:'ending',state:'concern',start:3,end:3.75,note:'Laat de reactie uitspelen.'}]};
 const row=await request(body);
 const next=await request();
 assert.deepEqual(next.reports.tiktok.current.items,row.items);
 assert.deepEqual(next.sound,report.sound);
 assert.equal(next.reports.tiktok.current.items.some(i=>i.id==='audio'&&i.state==='checked'),false);
 assert.equal(next.reports.youtube.current,null);
 await request(body,409);
 assert.equal(db.preflight.length,1);
 assert.equal(db.submission.length,0);
});
test('File replacement, draft edits and new revisions invalidate notes but preserve history',async t=>{
 const {request,db,file}=await fixture(t);
 const first=await request();
 assert.equal(first.findings[0].start,2);
 const body={key:first.reports.tiktok.key,platform:'tiktok',previousId:null,items:[]};
 const saved=await request(body);
 db.planDraft.push({id:'plan-c-tiktok',d:{caption:'New caption'}});
 const second=await request();
 assert.equal(second.reports.tiktok.current,null);
 assert.equal(second.reports.youtube.key,first.reports.youtube.key);
 await request({...body,previousId:saved.id},409);
 await fs.writeFile(file,'different');
 const third=await request();
 assert.notEqual(third.hash,second.hash);
 await request({...body,key:second.reports.tiktok.key},409);
 db.clip[0].revision++;
 await request(null,409);
 db.clip[0].export.revision++;
 assert.equal((await request()).reports.tiktok.history[0].id,saved.id);
 db.clip[0].export.file='../clip-c-1.mp4';
 await request(null,409);
 db.clip[0].trashedAt='today';
 await request(null,404);
});
test('Eligibility stays separate per platform, including restriction, eligible and missing evidence',async t=>{
 const {request,db}=await fixture(t);
 const before=await request();
 db.evidence.push({platform:'tiktok',clipId:'c',video:'a',snapshots:[
  {at:'2026-01-01',eligibility:'restricted',notice:'Niet-originele, laagwaardige en QR-codecontent',scope:'post',appeal:'denied'},
  {at:'2026-01-02',eligibility:'unknown'}]},
  {platform:'tiktok',video:'b',sourceId:'s',snapshots:[{at:'2026-01-01',eligibility:'eligible'}]},
  {platform:'tiktok',video:'c',creator:'artist',snapshots:[]});
 const {reports}=await request();
 const [past,other,missing]=reports.tiktok.related;
 assert.equal(past.restriction.appeal,'denied');
 assert.deepEqual(past.restriction.checks,['contribution','overlay']);
 assert.equal(past.eligibility,'unknown');
 assert.equal(other.eligibility,'eligible');
 assert.equal(missing.eligibility,'unknown');
 assert.equal(missing.restriction,null);
 assert.equal(reports.youtube.related.length,0);
 assert.equal(reports.youtube.key,before.reports.youtube.key);
 assert.notEqual(reports.tiktok.key,before.reports.tiktok.key);
});
test('Overlay timestamps, cut positions and transcript follow export seconds',()=>{
 const segments=[{start:10,end:14},{start:20,end:24}];
 const {cues,findings}=inspectTimeline({...clip,segments,speed:2,captions:[{start:21,end:23,text:'Hi'}]},info,
  ['Mogelijk wisselend watermerk. Controleer links rond 1 s en rechts rond 3 s.']);
 assert.deepEqual(cues,[{start:2.5,end:3.5,text:'Hi'}]);
 assert.deepEqual(findings.map(f=>f.start),[1,3,2]);
 const layers=[{kind:'insert',at:1,duration:1,cleared:true,credit:'Camera B'},{kind:'sound',at:2,duration:1}];
 const extra=inspectTimeline({...clip,layers},info,[]).findings;
 assert.match(extra[0].text,/Camera B/);
 assert.match(extra[1].text,/ontbreekt/);
 assert.equal(extra[1].end,3);
 assert.equal(comparisons([],clip,{},'tiktok').length,0);
});
test('Unknown is allowed, rights and contribution need notes, concerns need valid ranges',()=>{
 const checks=questions('youtube',61);
 assert.match(checks.at(-1).hint,/Content ID/);
 assert.doesNotMatch(questions('youtube',60).at(-1).hint,/Content ID/);
 const item={id:'rights',state:'unknown',note:'',start:null,end:null};
 assert.deepEqual(answers([item],checks,61),[item]);
 for(const changes of [{state:'checked'},{state:'checked',id:'contribution'},{state:'concern',note:'fix'},{start:-1,end:3},{start:3,end:62},{id:'feed'}])
  assert.throws(()=>answers([{...item,...changes}],checks,61));
 assert.throws(()=>answers([item,item],checks,61));
});
const post=(video,views,watch)=>({platform:'youtube',clipId:'clip'+video,video,creator:'Artist',publishedAt:'2026-01-0'+video+'T00:00:00Z',
 snapshots:[{visibility:'public',at:'2026-01-15T00:00:00Z',views,watch}]});
const story={sourceId:'a',segments:[{start:0,end:25}],title:'Here it is',captionFont:'Arial',
 dialogue:'Welcome back everyone this is the moment the girl finds her lost keys in the snow'};
test('D10 consistent style, creator, intro and title do not group three unrelated stories',()=>{
 const stories=['a tiny bird flew away before we could photograph it','how we cooked the biggest pizza in the whole city','the castle stood on top of a very steep cliff'];
 const review=channelReview([post('1',120,12),post('2',10,40),post('3',30,null)],'youtube',story,p=>({
  ...story,dialogue:'Welcome back everyone '+stories[p.video-1],segments:[{start:100,end:128}]}));
 assert.equal(review.compared,3);
 assert.deepEqual(review.groups.similar,[]);
 assert.deepEqual(review.groups.recent,['3','2','1']);
 assert.deepEqual(review.groups.views,['1','3','2']);
 assert.deepEqual(review.groups.watch,['2','1']);
 const intro='this is another daily story from your favorite channel ';
 assert.deepEqual(channelReview([post('1')],'youtube',{...story,dialogue:intro+'a car'},()=>({
  ...story,sourceId:'b',dialogue:intro+'a horse'})).groups.similar,[]);
});
test('D10 three recuts with new captions retain matched intervals or repeated dialogue',()=>{
 const review=channelReview([post('1'),post('2'),post('3')],'youtube',story,p=>({
  ...story,captionFont:'Different',title:'Another title',sourceId:p.video==='3'?'other':'a',
  segments:[{start:2,end:26}],dialogue:p.video==='1'?'different subtitles':story.dialogue.toUpperCase()}));
 assert.deepEqual(review.groups.similar,['3','2','1']);
 assert.equal(review.rows[0].evidence.spoken,1);
 assert.ok(review.rows[0].evidence.example);
 assert.deepEqual(review.rows[2].evidence.intervals,[{start:2,end:25}]);
 assert.equal(review.rows[2].evidence.seconds,23);
});
test('D10 unknown visibility, no matching version and dated reports cannot create lifetime comparisons',()=>{
 const other={...post('1',1000,50),platform:'tiktok'};
 const unknown={...post('2'),snapshots:[{visibility:'unknown',views:50}]};
 const period=post('3',20,8);
 period.snapshots[0].period='7d';
 const review=channelReview([other,unknown,period],'youtube',story,()=>null);
 assert.equal(review.compared,0);
 assert.equal(review.rows[0].evidence,null);
 assert.deepEqual(review.groups,{recent:['3'],views:[],watch:[],similar:[]});
 assert.equal(channelReview([],'tiktok',story,()=>story).total,0);
});
test('D10 exact historical stamp retains proof after an edit and excludes private permission notes',async t=>{
 const {request,db}=await fixture(t);
 db.clip[0].remake={source:{credit:'Artist',permission:'private-document'},reference:{credit:'unrelated'},contribution:'Detailed explanation'};
 const first=await request();
 assert.ok(first.findings.some(f=>f.text.includes('lokale montage')));
 assert.doesNotMatch(JSON.stringify(first),/private-document|unrelated/);
 const saved=await request({key:first.reports.youtube.key,platform:'youtube',previousId:null,items:[]});
 db.evidence.push({...post('1',21,10),clipId:'c',stamp:saved.stamp,revision:1});
 db.clip[0].revision=2;
 db.clip[0].export.revision=2;
 const next=await request();
 assert.deepEqual(next.reports.youtube.channel.groups.similar,['1']);
 assert.equal(next.reports.tiktok.channel.total,0);
 db.evidence[0].stamp='mismatch';
 assert.equal((await request()).reports.youtube.channel.compared,0);
});

test('The review reflects the audible cut, muted pictures still count and off-cut sounds do not',()=>{
 const sound={kind:'sound',at:2,duration:6,cleared:true,credit:'our cue'};
 const layers=[sound,{...sound,at:0,volume:0},{...sound,mute:true},{...sound,enabled:false},
  {...sound,at:4},{...sound,kind:'insert',mute:true,credit:'Interview'}];
 const checks=audio=>inspectTimeline({...clip,layers},{...info,audio},[]).findings.filter(f=>f.check==='rights');
 assert.deepEqual(checks(true).map(f=>[f.start,f.end]),[[2,4],[2,4]]);
 assert.match(checks(false)[0].text,/Interview/);
 assert.equal(checks(false).length,1);
});
test('Music and realistic media declarations are explicit, local and separate for each destination',async t=>{
 const {request,db}=await fixture(t);
 db.publicationDraft=[{id:'publication-c',d:{title:'Shared title',synthetic:true}}];
 const r=await request();
 assert.equal(r.reports.instagram.draft,'');
 assert.match(r.reports.instagram.checks.at(-1).hint,/Instagram/);
 assert.equal(r.reports.youtube.plannedLabel,null);
 assert.equal(r.reports.tiktok.plannedLabel,null);
 const item={id:'disclosure',state:'checked',note:'Only the bed',start:null,end:null};
 const body={platform:'instagram',key:r.reports.instagram.key,previousId:null,items:[item]};
 await request(body,400);
 await request({...body,items:[{...item,state:'unknown',disclosure:{music:42}}]},400);
 const d={music:'yes',media:'no',label:'yes'};
 const saved=await request({...body,items:[{...item,disclosure:{...d,account:'do not save'}}]});
 assert.deepEqual(saved.items,[{...item,disclosure:d}]);
 const again=(await request()).reports;
 assert.equal(again.instagram.current.id,saved.id);
 assert.equal(again.youtube.current,null);
 assert.equal(again.tiktok.current,null);
 await request({...body,items:[{...item,disclosure:d}]},409);
 const pending=await request({...body,platform:'tiktok',key:again.tiktok.key,items:[{...item,state:'unknown'}]});
 assert.deepEqual(pending.items[0].disclosure,{music:'unknown',media:'unknown',label:'unknown'});
 assert.equal(db.submission.length,0);
 assert.equal(db.planDraft.length,0);
 assert.equal(db.publicationDraft[0].d.synthetic,true);
});
test('Only show a matching YouTube choice and bind review playback to a specific MP4',async t=>{
 const {request,db,file}=await fixture(t);
 db.clip[0].export.artifact='the-take';
 const first=await request();
 const key=require('node:crypto').createHash('sha256').update(JSON.stringify(['c',1,clip.export.file,first.hash])).digest('hex');
 db.planDraft.push({id:'plan-c-youtube',key,d:{synthetic:'yes'}});
 const current=await request();
 assert.equal(current.artifact,'the-take');
 assert.equal(current.reports.youtube.plannedLabel,'yes');
 assert.equal(current.reports.tiktok.plannedLabel,null);
 const {matchesPlayback}=require('../lib/preflight');
 assert.ok(matchesPlayback(db.clip[0],await fs.lstat(file),current.review));
 db.clip[0].export.artifact='other';
 assert.ok(!matchesPlayback(db.clip[0],await fs.lstat(file),current.review));
 db.clip[0].export.artifact='the-take';
 await fs.writeFile(file,'replaced!');
 await fs.utimes(file,new Date(1000),new Date(1000));
 assert.ok(!matchesPlayback(db.clip[0],await fs.lstat(file),current.review));
 assert.equal((await request()).reports.youtube.plannedLabel,null);
});
test('Repeating a replay cannot falsely increase shared source time or use the same second twice',()=>{
 const loop=[{start:2,end:5},{start:0,end:4},{start:2,end:5}];
 const a={...story,dialogue:'short cut',segments:[...loop,{start:30,end:42}]};
 const b={...story,dialogue:'other subject',segments:[...loop,{start:61,end:71}]};
 const answer=channelReview([post('1')],'youtube',a,()=>b);
 assert.equal(answer.rows[0].evidence.seconds,5);
 assert.deepEqual(answer.rows[0].evidence.intervals,[{start:0,end:5}]);
 assert.deepEqual(answer.groups.similar,[]);
 assert.equal(a.segments[0].start,2);
});

test('routine trim navigation preserves timed warnings at the same instant and saved decisions',async t=>{
 const {db,request}=await fixture(t);
 const first=await request();
 assert.deepEqual(first.cutMarkers,[]);
 db.clip[0].export.sourceSegments=[{start:10,end:12},{start:20,end:21},{start:30,end:31}];
 const a=await request(),byIndex=new Set(a.cutMarkers);
 assert.deepEqual(a.cutMarkers.map(i=>a.findings[i].start),[2,3]);
 assert.ok(a.findings.some((f,i)=>f.check==='overlay'&&f.start===2&&!byIndex.has(i)));
 const items=[{id:'context',state:'concern',start:1,end:3,note:'Review the gap.'}];
 const saved=await request({platform:'tiktok',key:a.reports.tiktok.key,previousId:null,items});
 assert.deepEqual(saved.findings,a.findings);
 const b=await request();
 assert.deepEqual(b.reports.tiktok.current.items,items);
 assert.equal(b.reports.tiktok.current.id,saved.id);
 assert.ok(!b.reports.youtube.current&&!b.reports.instagram.current);
 assert.deepEqual(b.cutMarkers,a.cutMarkers);
});

test('only fully covered privacy intervals with identical messages collapse in the display',()=>{
 const {reviewNavigation}=require('../lib/preflight');
 const note=(start,end,text='A',check='context')=>({start,end,text,check});
 const findings=[note(9,12),note(5,13),note(9,12,'B'),note(11,14),note(11,13),
  note(9,12,'A','overlay'),note(null,null),note(20,25),note(5,13),note(10,10)];
 const raw=structuredClone(findings);
 const nav=reviewNavigation(findings);
 assert.deepEqual(nav.coveredMarkers.sort((a,b)=>a-b),[0,4,8]);
 assert.deepEqual(findings,raw);
});
