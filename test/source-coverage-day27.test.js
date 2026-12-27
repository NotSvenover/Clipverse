'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const mine=new vm.Script(fs.readFileSync(require.resolve('../public/mine.js'),'utf8'));

const source={id:'video',name:'Sample',media:{duration:912.4}};
const point={offset:300,blocks:2,transcriptCount:47,transcriptEnd:384.7};
const scan={id:'scan',type:'url',sourceId:source.id,status:'cancelled',created:'2024-05-01',analysisSeconds:300,
 totalAnalysisSeconds:912.4,analysisPercent:33,checkpoint:point};
const complete={...scan,id:'prior',status:'done',created:'2024-04-01',analysisSeconds:912.4,
 checkpoint:{offset:912.4,transcriptEnd:819,transcriptCount:110}};
const batch={id:'pick',type:'analyze',sourceId:source.id,status:'done',created:'2024-06-01',comedyBatch:true};

function render(jobs,sources=[source],scope){
 const state={jobs,sources,clips:[]},fields=new Map();
 const $=key=>{
  if(!fields.has(key))fields.set(key,{value:key==='#mineSort'?'new':''});
  return fields.get(key);
 };
 let html;
 const context={window:{},document:{addEventListener(){},querySelectorAll:()=>[]},$,state:null,
  esc:text=>String(text??'').replaceAll('"','&quot;'),when:()=>'',time:value=>Math.floor(value)+'s',
  safeUrl:()=>'',directButtons:()=>'',update:(_,content)=>{html=content}};
 mine.runInNewContext(context);
 context.state=state;
 context.window.renderMine(scope);
 return html;
}

test('a later selection, import or export does not hide a stopped local scan or move its resume point',()=>{
 const html=render([batch,{...batch,type:'url',prepareOnly:true},{...batch,type:'export'},scan]);
 assert.match(html,/Lokale analyse geannuleerd/);
 assert.match(html,/300s van 912s/);
 assert.match(html,/Laatste transcriptregel eindigt op 384s\. De blokken overlappen/);
 assert.match(html,/data-task="scan" data-retry="scan">Analyse hervatten vanaf 300s/);
 assert.doesNotMatch(html,/afgerond|data-auto-source|data-retry="pick"/);
});

test('a partial rerun preserves an earlier completed pass and does not encourage duplicate work',()=>{
 for(const jobs of [[scan,complete],[complete,scan]]){
  const html=render(jobs.map(j=>j===scan?{...scan,type:'analyze',status:'failed'}:j));
  assert.match(html,/Eerdere analyse afgerond\. Heranalyse mislukt/);
  assert.match(html,/300s van 912s/);
  assert.doesNotMatch(html,/data-retry/);
 }
 const resumed={...complete,updated:'2024-07-12'};
 assert.match(render([scan,resumed]),/Lokale analyse afgerond/);
 assert.doesNotMatch(render([scan,resumed]),/Heranalyse|data-retry/);
});

test('selection-only, empty, unfinished and legacy scans never claim full transcript coverage',()=>{
 assert.match(render([batch]),/Momentselectie afgerond\. Lokale analyse onbekend/);
 const failed=render([{...batch,status:'failed',error:'private text'}]);
 assert.match(failed,/Momentselectie mislukt\. Lokale analyse onbekend/);
 assert.doesNotMatch(failed,/private text|data-retry/);
 assert.match(render([{...scan,status:'done',analysisPercent:100}]),/Lokale analyse gedeeltelijk/);
 assert.match(render([{...complete,checkpoint:undefined}]),/Lokale analyse afgerond/);
 assert.doesNotMatch(render([complete]),/transcript|data-retry/);
 const firstBlock=render([{...scan,analysisSeconds:undefined,checkpoint:undefined,readPosition:{seconds:81}}]);
 assert.match(firstBlock,/Geen voortgang opgeslagen/);
 assert.doesNotMatch(firstBlock,/81s|data-retry/);
 const silent=render([{...scan,checkpoint:{...point,transcriptCount:0,transcriptEnd:0}}]);
 assert.match(silent,/data-retry="scan"/);
 assert.doesNotMatch(silent,/transcriptregel/);
});

test('the existing retry control stays off when work is active or the checkpoint is unsafe',()=>{
 for(const status of ['running','queued','paused']){
  assert.doesNotMatch(render([scan,{...batch,status,type:'export'}]),/data-retry/);
  assert.doesNotMatch(render([{...scan,status}]),/data-retry/);
 }
 for(const patch of [
  {retryAvailable:false},{prepareOnly:true},{type:'live'},{archiveVersion:3},
  {totalAnalysisSeconds:930},{analysisSeconds:301,checkpoint:{...point,offset:301}},
  {analysisSeconds:150},{analysisSeconds:Infinity},{checkpoint:undefined},
  {checkpoint:{...point,transcriptCount:-1}},{checkpoint:{...point,transcriptEnd:930}},
 ]){
  assert.doesNotMatch(render([{...scan,...patch}]),/data-retry/);
 }
 assert.doesNotMatch(render([{...scan,analysisSource:'video:other'}],[{...source,sha256:'changed'}]),/data-retry/);
 assert.match(render([scan,{...batch,status:'running',sourceId:'other'}]),/data-retry="scan"/);
});

test('coverage is scoped to the current source, not a saved link, missing file, archive, live window or bin',()=>{
 for(const patch of [{media:null},{missing:true},{liveWindow:{}},{radar:{}},{temporary:true},{id:'other'}]){
  assert.doesNotMatch(render([scan],[{...source,...patch}]),/Lokale analyse|data-retry/);
 }
 assert.doesNotMatch(render([scan],[{...source,mineHidden:true}],{trash:true}),/Lokale analyse|data-retry/);
});

test('one history pass handles many sources and jobs without fetching transcript text',()=>{
 const sources=Array.from({length:300},(_,i)=>({...source,id:'video'+i}));
 let passes=0;
 const jobs={*[Symbol.iterator](){
  passes++;
  for(let i=0;i<10000;i++)yield {type:'export',sourceId:'video'+(i%300)};
  yield {...scan,sourceId:'video8'};
 }};
 const html=render(jobs,sources);
 assert.equal(passes,1);
 assert.equal(html.match(/<article>/g).length,16);
 assert.equal(html.match(/data-retry=/g).length,1);
});
