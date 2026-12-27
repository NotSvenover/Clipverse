'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const evidence=require('../lib/evidence');
const {screen,clip}=require('./evidence-screen');

const publishedAt='2025-01-03T10:00:00Z',at='2025-01-04T10:00:00Z';
const video={tiktok:'1234512345123451234',youtube:'Synthetic_0'};
function post(platform,values,linked=true){
 const p=evidence.postInfo({platform,video:video[platform],publishedAt,stamp:linked?clip.stamp:null,withoutExport:!linked},linked?clip:null);
 const s=evidence.snapshot({source:'Test',at,visibility:'public',recognition:'short',...values},p);
 s.guidance=evidence.guide(platform,s);
 return evidence.summarize({...p,snapshots:[s],checkpoints:[]});
}

test('New observations keep the TikTok like timestamp separate from exit and like totals',async()=>{
 const item=post('tiktok',{likePeak:1.75,drop:1,likes:7});
 const {root,field,enter,save,writes}=await screen([item],'TikTok');
 root.click('Meting toevoegen');
 assert.equal(field('likePeak').value,'');
 assert.equal(field('likePeak').min,'0');
 assert.equal(field('likePeak').max,'8');
 assert.equal(field('likePeak').step,'any');
 assert.equal(field('feedShare'),undefined);
 enter('likePeak','0');enter('drop','2.25');enter('likes','12');
 enter('source','Test');enter('at','2025-01-05T12:00');
 await save();
 const {route,body}=writes[0];
 assert.equal(route,'/api/evidence/snapshot');
 assert.equal(body.likePeak,0);
 assert.equal(body.drop,2.25);
 assert.equal(body.likes,12);
 assert.equal(body.postId,item.id);
 assert.equal(item.snapshots[0].likePeak,1.75);
});

test('The timestamp follows the selected export and cannot leak into Shorts or Reels',async()=>{
 const {root,field,enter,save,writes}=await screen([],'TikTok');
 root.click('Publicatie koppelen');
 assert.equal(field('likePeak').max,'');
 enter('clipId',clip.clipId);assert.equal(field('likePeak').max,'8');
 enter('clipId','');assert.equal(field('likePeak').max,'');
 enter('likePeak','1.75');enter('platform','instagram');
 assert.equal(field('likePeak'),undefined);
 enter('platform','youtube');
 assert.equal(field('likePeak'),undefined);
 assert.equal(field('feedShare').max,'100');
 enter('video',video.youtube);enter('recognition','short');enter('feedShare','96.7');
 enter('publishedAt','2025-01-03T10:00');enter('at','2025-01-04T10:00');enter('source','Test');
 await save();
 const {body}=writes[0];
 assert.equal(body.platform,'youtube');
 assert.equal(body.feedShare,96.7);
 assert.equal(body.shown,null);
 assert.equal(body.feedViews,null);
 assert.equal(body.likePeak,undefined);
});

test('Exact stamped export opens on the chosen moment and offers four seconds of context',async()=>{
 const {root,body}=await screen([post('tiktok',{likePeak:4.25,drop:0,likes:8})],'TikTok');
 assert.match(root.text,/Uitval op 0 s terugkijken/);
 root.click('▷  Meeste likes op 4,25 s terugkijken');
 const player=body.querySelector('video');
 assert.equal(player.src,'/api/evidence/replay/demo/local-test');
 player.duration=8;player.onloadedmetadata();
 assert.equal(player.currentTime,4.25);
 assert.match(body.text,/Bekijk 2,25 – 6,25 s/);
});

test('Historical observations can replay a verified copy, including second zero',async()=>{
 const item=post('tiktok',{likePeak:0},false);
 item.receipt={id:'demo',proof:'fixture'};
 const later={...item.snapshots[0],at:'2025-01-05T10:00:00Z'};
 delete later.likePeak;
 item.snapshots.push(later);
 const {root,body}=await screen([item],'TikTok');
 assert.doesNotMatch(root.text,/Meeste likes op 0 s terugkijken/);
 root.click('Alle cijfers');
 assert.match(body.text,/Meeste likes op \(s\)\n—/);
 body.click('Meeste likes op 0 s');
 const player=body.querySelector('video');
 assert.equal(player.src,'/api/calendar/demo/preview?proof=fixture');
 player.duration=8;player.onloadedmetadata();
 assert.equal(player.currentTime,0);
 assert.match(body.text,/Bekijk 0 – 4 s/);
});

test('Missing or stale exports expose measured timestamps without misleading replay controls',async()=>{
 for(const linked of [true,false]){
  const item=post('tiktok',{likePeak:3.75,drop:1},linked);
  if(linked)item.stamp='superseded';
  const {root,body}=await screen([item],'TikTok');
  assert.match(root.text,/Uitval op 1 s · Meeste likes op 3,75 s/);
  assert.match(root.text,linked?/niet meer beschikbaar/:/Koppel de export/);
  root.click('Alle cijfers');
  assert.match(body.text,/Meeste likes op \(s\)\n3,75/);
  assert.ok(![...root.walk,...body.walk].some(n=>n.tag==='button'&&/Meeste likes|Uitval op/.test(n.textContent)));
 }
});

test('Shorts traffic share is visible with unknown impressions and never inferred from counters',async()=>{
 for(const [values,formatted] of [
  [{views:370,feedShare:96.7},'96,7%'],
  [{views:370,feedShare:0},'0%'],
  [{views:370,feedViews:123,shown:500},'—']
 ]){
  const {root,body}=await screen([post('youtube',values,false)],'YouTube Shorts');
  assert.ok(root.text.includes('Weergegeven in feed\n'+(values.shown??'—')+'\nWeergaven uit Shorts-feed\n'+(values.feedViews??'—')+'\nAandeel uit Shorts-feed\n'+formatted));
  if(values.feedShare===0)assert.match(root.text,/afgerond aandeel van 0%/);
  root.click('Alle cijfers');
  assert.ok(body.text.includes('Aandeel weergaven uit Shorts-feed\n'+formatted));
  assert.doesNotMatch(body.text,/Meeste likes/);
 }
});
