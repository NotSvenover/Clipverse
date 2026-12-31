'use strict';
const {localDate,plus,summarize}=require('../public/calendar-summary');
const test=require('node:test');
const assert=require('node:assert/strict');

test('local dates keep night clips separate through both daylight saving changes',()=>{
 assert.equal(plus('2026-03-28',2),'2026-03-30');
 assert.equal(plus('2026-10-25',1),'2026-10-26');
 assert.equal(plus('2026-12-27',7),'2027-01-03');
 assert.equal(localDate(Date.parse('2026-12-25T23:00:00Z')),'2026-12-26');
});
test('count confirmed imported work once and check real spacing across midnight with separate platforms',()=>{
 const rows=['20:30','23:00','23:35'].map((t,i)=>({at:'2026-12-25T'+t+':00Z',platform:'TikTok',status:'studio',videoId:String(i)}));
 rows.push({...rows[1],platform:'YouTube'},{...rows[2]},{...rows[1],status:'draft',videoId:'3'},
  {at:'bad date',platform:'TikTok',status:'studio'},{at:'2026-12-26T05:00:00Z',platform:'TikTok',status:'studio',videoId:'4'});
 const {byDay,alerts,invalid}=summarize(rows);
 assert.equal(invalid,1);
 assert.deepEqual(byDay.get('2026-12-26'),{TikTok:{night:2,day:1},YouTube:{night:1,day:0}});
 assert.equal(byDay.get('2026-12-25').TikTok.day,1);
 assert.equal(alerts.size,2);assert.equal(alerts.get(rows[1]).minutes,150);assert.equal(alerts.get(rows[2]).minutes,35);
 assert.equal(rows[2].status,'studio');
});
test('a confirmed Buffer reservation holds one TikTok slot without asserting native publication',()=>{
 const api=require('../public/calendar-summary');
 const row={platform:'TikTok',status:'studio',provider:'buffer',partial:true,id:'external-reservation',
  at:'2040-01-01T11:00:00Z',publicationVerified:false};
 const sample=api.summarize([row,{...row}]);
 assert.equal(sample.byDay.get('2040-01-01').TikTok.day,1);
 assert.deepEqual(require('../lib/tiktok-cadence').fromRows([row,{...row}]),[Date.parse(row.at)]);
 assert.equal(api.published(row,Date.parse('2040-01-02T00:00:00Z')),false);
 assert.equal(api.canPropose(row,Date.parse('2039-12-31T00:00:00Z')),false);
});
