'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {downloadMeter,transferClock}=require('../lib/transfer-meter');
const ui=require('../public/queue');
const start=Date.parse('2026-12-28T10:58:28Z');
const iso=t=>new Date(t).toISOString();
const view={esc:String,when:String,time:s=>s+'s',sources:new Map(),clips:new Map()};
function fixture(){
 let at=start,charged=0,count=0;
 const job={id:'core',type:'url',name:'CORE',stage:'Video ophalen',status:'running',started:iso(start),
  updated:iso(start),events:[{time:iso(start),stage:'Video ophalen'}]};
 const update=transferClock(()=>at);
 const feed=downloadMeter(n=>charged+=n,(value,data)=>{
  const reading=update(value,data);
  if(!reading)return;
  count++;
  job.downloadProgress=reading.progress;
  job.transfer=reading.transfer;
  job.updated=iso(reading.transfer.at);
 });
 return {job,feed,amount:()=>charged,count:()=>count,advance:s=>{at+=s*1000},
  draw:(args={})=>ui.card(job,{...view,...args},at),timing:()=>ui.timing(job,at)};
}

test('a resumed import takes its rate from new bytes, not its partial file or the stage clock',()=>{
 const f=fixture();
 f.advance(809);
 f.feed('CLIPVERSE: 11%|1100000000|401|10000000000|av01|none\r\n');
 assert.equal(f.timing().stage,809);
 assert.equal(f.timing().quiet,false);
 assert.doesNotMatch(f.draw(),/MB\/s|schatting|geen nieuwe voortgang/);
 f.advance(2);
 f.feed('CLIPVERSE:11.2%|1118000000|401|10000000000|av01|none\n');
 f.advance(2);
 f.feed('CLIPVERSE:11.4%|1136000000|401|10000000000|av01|none\n');
 assert.match(f.draw(),/11% van het beeld.*9,0 MB\/s/);
 assert.match(f.draw(),/990s voor dit downloaddeel/);
 assert.doesNotMatch(f.draw({stale:true}),/MB\/s|schatting/);
 f.advance(15);
 assert.doesNotMatch(f.draw(),/MB\/s|schatting/);
 f.advance(285);
 f.feed('CLIPVERSE:11.4%|1136000000|401|10000000000|av01|none\n');
 assert.equal(f.count(),3);
 assert.match(f.draw(),/300s geen nieuwe voortgang/);
 f.feed('CLIPVERSE:11.4%|1136000001|401|10000000000|av01|none\n');
 assert.doesNotMatch(f.draw(),/MB\/s|schatting|geen nieuwe voortgang/);
});

test('unknown size and a retry or track switch never carry over a rate or old percent',()=>{
 const f=fixture();
 f.feed('CLIPVERSE:99.9%|999|v|1000|av01|none\n');
 assert.match(f.draw(),/99% van het beeld/);
 f.advance(6);
 f.feed('CLIPVERSE:100%|1000|v|1000|av01|none\nCLIPVERSE:NA|10|a|NA|none|');
 assert.match(f.draw(),/100% van het beeld/);
 f.feed('opus\n');
 assert.equal(f.job.transfer.part,'audio');
 assert.equal(f.job.downloadProgress,undefined);
 assert.doesNotMatch(f.draw(),/100%|MB\/s|schatting/);
 f.advance(4);
 f.feed('CLIPVERSE:NA|320010|a|NA|none|opus\n');
 assert.match(f.draw(),/80 kB\/s/);
 assert.doesNotMatch(f.draw(),/schatting/);
 f.advance(2);
 f.feed('CLIPVERSE:0.0%|0|a|400000|none|opus\n');
 assert.match(f.draw(),/0% van de audio/);
 assert.doesNotMatch(f.draw(),/kB\/s|schatting/);
 assert.equal(f.amount(),321010);
});

test('old extractor lines, absent totals and repeated zero percent retain accurate activity',()=>{
 const f=fixture();
 f.feed('CLIPVERSE:0.0%|NA|v\n');
 f.advance(300);
 f.feed('CLIPVERSE:0.0%|NA|v\n');
 assert.equal(f.timing().quiet,true);
 f.feed('CLIPVERSE:1.0%|10|v\n');
 assert.equal(f.timing().quiet,false);
 f.advance(300);
 f.feed('CLIPVERSE:1.0%|11|v\n');
 assert.equal(f.timing().quiet,false);
 assert.match(f.draw(),/1% van dit downloaddeel/);
 assert.equal(f.amount(),11);
 assert.doesNotMatch(f.draw(),/schatting/);
});
