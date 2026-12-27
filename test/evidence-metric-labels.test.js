'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {screen}=require('./evidence-screen');
const {postInfo,snapshot,summarize,guide,shortsReach}=require('../lib/evidence');

const publishedAt='2020-06-01T10:00:00Z',at='2020-06-02T10:00:00Z';
const metrics=['shown','feedViews','feedShare','stayed','engaged','feedEngaged','viewed','watch'];
function observation(i,fields){
 const post=postInfo({platform:'youtube',video:String(i).padStart(11,'0'),publishedAt,withoutExport:true});
 const s=snapshot({source:'Studio',visibility:'public',recognition:'short',at,...fields},post);
 s.guidance=guide('youtube',s);
 return summarize({...post,snapshots:[s],checkpoints:[]});
}
async function openForm(){
 const ui=await screen([],'YouTube Shorts');
 ui.root.click('Publicatie koppelen');
 for(const [k,v] of Object.entries({video:'ExampleAb01',publishedAt:'2020-06-01T10:00',at:'2020-06-02T10:00',
  visibility:'public',source:'Studio',recognition:'short'}))ui.enter(k,v);
 return ui;
}

test('Dutch Shorts entry distinguishes native metrics and keeps them optional and unique',async()=>{
 const {body,field,enter,save,writes}=await openForm();
 for(const key of metrics){
  assert.equal(body.walk.filter(e=>e.name===key).length,1,key);
  assert.equal(field(key).required,false,key);
 }
 assert.equal(field('shown').parentElement.textContent,'Weergegeven in feed');
 assert.equal(field('feedViews').parentElement.textContent,'Weergaven uit Shorts-feed');
 assert.equal(field('feedShare').parentElement.textContent,'Aandeel weergaven uit Shorts-feed (%)');
 assert.equal(field('stayed').parentElement.textContent,'Bleef kijken (%)');
 assert.equal(field('engaged').parentElement.textContent,'Volledige weergaven (totaal)');
 assert.equal(field('feedEngaged').parentElement.textContent,'Volledige weergaven uit Shorts-feed');
 assert.equal(field('viewed').parentElement.textContent,'Gemiddeld percentage bekeken (%)');
 assert.equal(field('shown').step,'1');
 assert.equal(field('feedViews').step,'1');
 assert.equal(field('feedShare').step,'any');
 assert.equal(field('stayed').max,'100');
 assert.match(body.text,/Gemiddelde weergaveduur \(s\)/);
 assert.match(body.text,/alleen het aandeel/);
 assert.match(body.text,/kanaaltotaal.*miniatuurvertoningen/);
 assert.match(body.text,/afspeellocatie.*waar/i);
 assert.match(body.text,/‘Bleef kijken’.*wegvegen.*Kijkersbehoud.*per seconde/);
 assert.match(body.text,/Volledige weergaven.*eerste seconden.*uitgekeken/);
 assert.equal(body.walk.some(e=>/playback|location|afspeellocatie/i.test(e.name||'')),false);
 enter('feedShare','0');
 enter('stayed','31.25');
 await save();
 const s=snapshot(writes[0].body,postInfo(writes[0].body));
 assert.equal(s.feedShare,0);
 assert.equal(s.stayed,31.25);
 for(const k of ['views','shown','feedViews','engaged','feedEngaged','viewed','watch'])assert.equal(s[k],null,k);
 assert.equal(s.retention.length,0);
});

test('A public Shorts counter cannot reuse Studio values after changing the report type',async()=>{
 const {field,enter,save,writes}=await openForm();
 for(const key of metrics)enter(key,'5');
 enter('period','item');
 for(const key of metrics)assert.equal(field(key).disabled,true,key);
 enter('period','lifetime');
 for(const key of metrics)assert.equal(field(key).disabled,false,key);
 enter('period','item');
 enter('views','0');
 await save();
 const input=writes[0].body;
 assert.equal(input.views,0);
 for(const key of metrics)assert.equal(input[key],undefined,key);
});

test('A direct choice percentage can stand alone without a feed denominator or retention curve',async()=>{
 const item=observation(1,{stayed:0});
 const s=item.snapshots[0];
 assert.match(s.guidance,/Bleef kijken/);
 assert.match(s.guidance,/onbekend/);
 assert.equal(s.shown,null);
 assert.equal(s.feedViews,null);
 const day=shortsReach([item]).reports.find(r=>r.h===24);
 assert.equal(day.unknown,1);
 assert.equal(day.reported,1);
 assert.equal(day.missingViews,1);
 assert.deepEqual(day.stayed,{n:1,value:0});
 const {root,body}=await screen([item],'YouTube Shorts');
 assert.match(root.text,/Bleef kijken\n0%/);
 assert.match(root.text,/Volledige weergaven\n—/);
 assert.doesNotMatch(root.text,/beperkt bereik|onderdrukt|geblokkeerd|Kijkersbehoud\n/);
 root.click('Alle cijfers');
 assert.match(body.text,/Bleef kijken\n0%/);
 assert.match(body.text,/Weergegeven in feed\n—/);
});

test('Source counts, rounded zero share and absent breakdown have separate same-age bins',()=>{
 const rows=[
  {views:7,feedShare:0,stayed:10},
  {views:7,feedShare:0,feedViews:0,stayed:50},
  {views:7,feedShare:0,feedViews:1},
  {views:7,traffic:'Afspeellocatie',playbackLocation:'SHORTS_FEED'},
  {views:7,feedShare:75,shown:16},
  {views:0,shown:0},
  {views:6,feedShare:90,stayed:89,period:'7d',periodEnd:'2020-06-02'},
  {views:7,feedShare:30,shown:0,stayed:96}
 ].map((fields,i)=>observation(i,fields));
 const day=shortsReach(rows).reports.find(r=>r.h===24);
 assert.equal(day.reported,6);
 assert.equal(day.unusable,1);
 assert.equal(day.traffic,2);
 assert.equal(day.noTraffic,1);
 assert.equal(day.zeroShare,1);
 assert.equal(day.noBreakdown,2);
 assert.equal(day.traffic+day.noTraffic+day.zeroShare+day.noBreakdown,day.reported);
 assert.deepEqual(day.stayed,{n:2,value:30});
 assert.equal(day.shown,1);
 assert.equal(day.unknown,4);
 assert.equal(day.zero,1);
});
