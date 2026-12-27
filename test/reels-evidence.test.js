'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const evidence=require('../lib/evidence');

// Exercise the real local forms with synthetic counters, without a platform account.
class Element {
 constructor(tag){this.tag=tag;this.children=[];this.value='';this.isConnected=true}
 append(n){n.parentElement=this;this.children.push(n)}
 replaceChildren(...nodes){this.children=[];nodes.forEach(n=>this.append(n))}
 setAttribute(k,v){this[k]=v}
 showModal(){}
 close(){this.parentElement.children=this.parentElement.children.filter(n=>n!==this)}
 remove(){this.close()}
 get walk(){return this.children.flatMap(n=>[n,...n.walk])}
 get elements(){return this.walk.filter(n=>n.name)}
 get valueAsNumber(){return Number(this.value)}
 get text(){return this.walk.map(n=>n.textContent).filter(Boolean).join('\n')}
 querySelector(tag){return this.walk.find(n=>n.tag===tag)}
 click(name){return this.walk.find(n=>n.tag==='button'&&n.textContent===name).onclick()}
}
const clip={clipId:'demo',revision:4,stamp:'local-test',title:'Montage'};
async function screen(posts=[]){
 const root=new Element('div'),tabs=new Element('div'),window={},writes=[],reads=[];
 const document={body:new Element('body'),createElement:n=>new Element(n),getElementById:id=>id==='evPlatforms'?tabs:null};
 const html=fs.readFileSync(require.resolve('../public/index.html'),'utf8').split('id="evPlatforms"')[1].split('</div>')[0];
 for(const [,value,textContent] of html.matchAll(/<button[^>]*value="(\w+)"[^>]*>([^<]+)<\/button>/g))tabs.append(Object.assign(new Element('button'),{value,textContent}));
 const data={clips:[clip],posts,reviews:[],metrics:[],growth:[],cohorts:[]};
 const context=vm.createContext({
  window,document,URL,
  api:async route=>{
   reads.push(route);
   if(route==='/api/evidence')return data;
   if(route==='/api/goals')return [{platform:'instagram',title:'Legacy',followers:888,views:999}];
   return {};
  },
  post:async(route,body)=>{writes.push({route,body:JSON.parse(JSON.stringify(body))});return {}},
  FormData:class{constructor(f){return f.elements.filter(n=>!n.disabled).map(n=>[n.name,n.value||n.children[0]?.value||''])}}
 });
 for(const file of ['goals','evidence'])vm.runInContext(fs.readFileSync(require.resolve('../public/'+file+'.js'),'utf8'),context);
 await window.cvEvidence.mount(root);
 tabs.click('Instagram Reels');
 const form=()=>document.body.querySelector('form');
 const field=name=>form().elements.find(n=>n.name===name);
 const enter=(name,value)=>{const el=field(name);el.value=value;el.oninput?.();el.onchange?.({target:el})};
 const save=async()=>{
  await form().onsubmit({preventDefault(){}});
  await new Promise(resolve=>setImmediate(resolve)); // async refresh after a successful local save
 };
 return {root,tabs,window,writes,reads,body:document.body,field,enter,save};
}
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
 for(const [key,value] of Object.entries({periodEnd:'2025-01-03',reach:'80',watch:'2.5',initialViews:'90',watchTotal:'100.3',followers:'2',points:'3 70',drop:'1.2'}))enter(key,value);
 enter('period','item');
 assert.equal(field('periodEnd').required,false);
 enter('video','Synthetic');enter('source','Test');enter('at','2025-01-04T10:00');enter('shares','2');enter('omit_shares','0');
 await save();
 const input=writes[0].body;
 for(const k of ['periodEnd','reach','watch','watchTotal','initialViews','followers','drop','shown','completion','quickCheck','forYou','recognition'])assert.equal(input[k],undefined,k);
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
 assert.match(root.text,/Likes\n0\nGedeeld\n2/);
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
