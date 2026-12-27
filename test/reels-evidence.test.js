'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const evidence=require('../lib/evidence');
const {screen,clip}=require('./evidence-screen');
const at='2025-01-04T15:00:00Z';
function sample(video,values,publishedAt){
 const p=evidence.postInfo({platform:'instagram',withoutExport:true,video,publishedAt});
 const s=evidence.snapshot({source:'Test',at,visibility:'public',...values},p);
 s.guidance=evidence.guide('instagram',s);
 return evidence.summarize({...p,snapshots:[s],checkpoints:[]});
}

test('Reel link or shortcode is local, case-sensitive and stripped of query data',async()=>{
 const {root,body,enter,save,writes}=await screen();
 for(const raw of ['Ab_c-D1','/reel/Ab_c-D1/','https://www.instagram.com/reel/Ab_c-D1?igsh=fake','https://instagram.com/demo.profile/reel/Ab_c-D1/#fragment']){
  root.click('Reel registreren');
  enter('video',raw);enter('source','Test');enter('at','2025-01-04T10:00');enter('views','0');
  await save();
  const {route,body:input}=writes.at(-1);
  assert.equal(route,'/api/evidence/snapshot');
  assert.equal(input.video,'Ab_c-D1');
  assert.equal(input.platform,'instagram');
  assert.equal(input.publishedAt,null);
  assert.equal(input.withoutExport,true);
  assert.equal(input.period,'item');
  assert.equal(input.views,0);
 }
 root.click('Reel registreren');
 for(const invalid of ['https://instagram.com.example.org/reel/AbC/','https://www.instagram.com/p/AbC/','https://www.tiktok.com/@demo/video/123456789012345','https://instagram.com/reel/a/b/','X'.repeat(65)]){
  enter('video',invalid);await save();
  assert.match(body.text,/Vul de link of code/);
 }
 assert.equal(writes.length,4);
});

test('Public counters omit hidden Insights, dates and foreign metrics across form switches',async()=>{
 const {root,field,enter,save,writes}=await screen();
 root.click('Reel registreren');
 assert.equal(field('publishedAt').required,false);
 assert.equal(field('at').required,true);
 assert.equal(field('at').value,'');
 enter('clipId',clip.clipId);assert.equal(field('publishedAt').required,true);enter('clipId','');
 enter('platform','youtube');enter('shown','200');
 enter('platform','tiktok');enter('completion','51');
 enter('platform','instagram');
 assert.equal(field('at').value,'');
 enter('period','7d');
 assert.equal(field('periodEnd').required,true);
 for(const [key,value] of Object.entries({periodEnd:'2025-01-03',viewers:'71',nonFollowerShare:'79.4',reach:'80',watch:'2.5',initialViews:'90',watchTotal:'100.3',followers:'2',points:'3 70',drop:'1.2'}))enter(key,value);
 enter('period','item');
 assert.equal(field('periodEnd').required,false);
 enter('video','Synthetic');enter('source','Test');enter('at','2025-01-04T10:00');enter('shares','2');enter('omit_shares','0');
 await save();
 const input=writes[0].body;
 for(const k of ['periodEnd','viewers','nonFollowerShare','reach','watch','watchTotal','initialViews','followers','drop','shown','completion','quickCheck','forYou','recognition'])assert.equal(input[k],undefined,k);
 assert.deepEqual(input.retention,[]);
 assert.equal(input.views,null);
 assert.equal(input.excluded.shares,0);
 assert.equal(input.excluded.likes,null);
});

test('Sparse Reel observations keep unknown age, reach and correction distinct from zero',async()=>{
 const posts=[sample('First',{views:1,shares:2,likes:0}),sample('Second',{views:0,at:'2025-01-04T14:00:00Z'}),sample('Third',{at:'2025-01-04T13:00:00Z'})];
 const {root,body,window,reads,tabs}=await screen(posts);
 assert.match(root.text,/1 weergave\n/);
 assert.match(root.text,/0 weergaven/);
 assert.match(root.text,/— weergaven/);
 assert.match(root.text,/Gemeten na\n—\nBereikte accounts\n—/);
 assert.match(root.text,/Likes\n0\nReacties\n—\nGedeeld\n2\nOpgeslagen\n—/);
 assert.match(root.text,/Plaatsingstijd onbekend/);
 assert.doesNotMatch(root.text,/Doelmeting|CSV|TikTok|Shorts|Voor jou|Uitgekeken|Vergelijk|organisch|Legacy|NaN|undefined|888|999/i);
 root.click('Alle cijfers');
 assert.match(body.text,/Gedeeld totaal 2 · uitgesloten — · na correctie —/);
 assert.doesNotMatch(body.text,/organisch|Shorts|Voor jou|Uitgekeken|— uur/);
 reads.length=0;await window.cvEvidence.mount(root);
 assert.deepEqual(reads,['/api/evidence']);
 await tabs.click('TikTok');root.click('Archief');
 assert.match(root.text,/CSV importeren/);
 tabs.click('Instagram Reels');
 assert.doesNotMatch(root.text,/CSV importeren|Archief/);
 assert.equal(window.cvGoals.form('instagram'),undefined);
 assert.equal(window.cvGoals.goals(null,'instagram'),undefined);
 assert.throws(()=>require('../lib/goals').measurement({platform:'instagram',views:1,title:'Example'}),/Instagram Reels/);
});

test('Rolling Reel insights keep reported watch, reach and corrected shares apart from organic claims',async()=>{
 const {root,body}=await screen([sample('Example',{period:'28d',periodEnd:'2025-01-03',promotion:'boosted',
  views:125,watch:4.5,reach:0,initialViews:55,watchTotal:300.25,shares:3,excluded:{shares:1},followers:0},'2025-01-03T15:00:00Z')]);
 assert.match(root.text,/28 dagen t\/m 3 jan.*2025/);
 assert.match(root.text,/Gemeten na\n24 uur\nBereikte accounts\n0\nGem. kijktijd\n4,5 s/);
 assert.match(root.text,/Nieuwe volgers via Reel\n0/);
 assert.match(root.text,/Gedeeld na correctie · 2/);
 root.click('Alle cijfers');
 assert.match(body.text,/Eerste weergaven\n55\nTotale kijktijd \(s\)\n300,25/);
 assert.match(body.text,/Gedeeld totaal 3 · uitgesloten 1 · na correctie 2/);
 assert.doesNotMatch(body.text,/organisch [0-9]/i);
});

test('An unknown publication time can be supplied later, and is required when binding a Reel to an export',async()=>{
 const reel=sample('Demo',{views:2});
 const {root,field,enter,save,writes}=await screen([reel]);
 root.click('Meting toevoegen');
 assert.equal(field('publishedAt').required,false);
 assert.equal(field('at').value,'');
 enter('publishedAt','2025-01-01T10:00');enter('at','2025-01-05T13:00');enter('source','Test');
 await save();
 assert.equal(writes[0].body.postId,reel.id);
 assert.equal(writes[0].body.withoutExport,true);
 assert.equal(writes[0].body.publishedAt,new Date('2025-01-01T10:00').toISOString());
 root.click('Export koppelen');
 assert.equal(field('publishedAt').required,true);
 enter('publishedAt','2025-01-01T10:00');enter('clipId',clip.clipId);
 await save();
 assert.equal(writes[1].route,'/api/evidence/attach');
 assert.equal(writes[1].body.platform,'instagram');
 assert.equal(writes[1].body.stamp,clip.stamp);
 assert.equal(writes[1].body.publishedAt,writes[0].body.publishedAt);
});

test('An undated Insights report is exclusive to Reels and does not inherit a rolling date or reach',async()=>{
 const {root,field,enter,save,writes}=await screen();
 root.click('Reel registreren');
 enter('platform','youtube');
 assert.ok(!field('period').children.some(o=>o.value==='insight'));
 assert.equal(field('viewers'),undefined);
 assert.equal(field('nonFollowerShare'),undefined);
 enter('platform','instagram');
 assert.equal(field('period').children.find(o=>o.value==='insight').textContent,'Reel-inzichten zonder periode');
 enter('period','28d');enter('periodEnd','2025-01-03');
 enter('period','insight');
 assert.equal(field('periodEnd').required,false);
 assert.equal(field('periodEnd').disabled,true);
 assert.equal(field('viewers').step,'1');
 assert.equal(field('viewers').disabled,false);
 assert.equal(field('nonFollowerShare').max,'100');
 assert.equal(field('nonFollowerShare').step,'any');
 enter('source','Test');enter('video','Synthetic');enter('at','2025-01-04T10:00');
 enter('views','318');enter('viewers','219');enter('nonFollowerShare','88.4');enter('likes','3');
 await save();
 const input=writes[0].body;
 assert.equal(input.period,'insight');
 assert.equal(input.periodEnd,undefined);
 assert.equal(input.views,318);
 assert.equal(input.viewers,219);
 assert.equal(input.nonFollowerShare,88.4);
 assert.equal(input.reach,null);
 assert.equal(input.publishedAt,null);
});

test('Reel viewers, account reach and non-follower share never become a lifetime growth observation',async()=>{
 for(const [viewers,share,reach,likes] of [[219,88.4,null,3],[1,0,null,0],[null,null,207,null]]){
  const p=sample('Demo',{period:'insight',views:318,viewers,reach,nonFollowerShare:share,likes},'2025-01-02T15:00:00Z');
  const before=evidence.snapshot({source:'Test',at:'2025-01-03T15:00:00Z',period:'lifetime',views:500},p);
  const record=evidence.summarize({...p,snapshots:[before,...p.snapshots]});
  assert.equal(record.inconsistent,false);
  assert.equal(record.snapshots.at(-1).velocity,null);
  assert.deepEqual(Object.keys(evidence.checkpoints(record)),['24']);
  const {root,body}=await screen([record]);
  const percent=share==null?'—':String(share).replace('.',',')+'%';
  assert.match(root.text,/Reel-inzichten zonder periode/);
  assert.ok(root.text.includes('Kijkers\n'+(viewers??'—')+'\nBereikte accounts\n'+(reach??'—')+'\nWeergaven van niet-volgers\n'+percent));
  if(likes!=null)assert.ok(root.text.includes('Likes\n'+likes));
  assert.doesNotMatch(root.text,/gedaald|per uur|Vergelijken/);
  root.click('Alle cijfers');
  assert.ok(body.text.includes('Weergaven van niet-volgers\n'+percent));
  assert.match(body.text,/buiten de berekening van de groei sinds publicatie/);
 }
});
