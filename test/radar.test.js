const test=require('node:test'),assert=require('node:assert/strict');
const r=require('../lib/radar'),f=require('../public/framing');
const {chooseBounds,inspect}=require('../lib/highlights');
test('Radar considers another complete cut when the preferred cut loses the reaction',()=>{
 const levels=Array(60).fill(.05),times=[0,5,6,10,19,23,24];
 const speech=times.slice(1).map((end,i)=>({start:times[i],end:end-.2,text:'Test.'}));
 const args=[23,speech,60,22,levels,levels,'15-30'];
 const original=chooseBounds(...args),next=chooseBounds(...args,2);
 assert.ok(original.end<25);
 assert.ok(next.start<=21&&next.end>=25&&next.end-next.start>=15&&next.end-next.start<=30);
 assert.equal(chooseBounds(1,speech,60,22,levels,levels,'15-30',2),null);
});
test('Radar reports the first empty stage without accepting silent windows',()=>{
 const audit={seconds:0,signals:0,cuts:0,clear:0,stories:0};
 const levels=Array(30).fill(0);
 assert.deepEqual(inspect({audit,levels,visuals:levels,frames:[],segments:[],semantics:[],duration:30,target:22,threshold:0,offset:0,startLimit:0,endLimit:30}),[]);
 assert.equal(audit.seconds,28);
 assert.match(r.summary({...audit,proposals:0,gameplay:0,reactions:0,matched:0}),/geen duidelijke piek/);
 assert.match(r.summary({seconds:20,signals:9,cuts:7,clear:6,stories:5,proposals:4,gameplay:2,reactions:0,matched:0}),/buiten kijkersclip/);
});
const face=x=>({x,y:.7,h:.19,score:.98});
const frames=Array.from({length:20},(_,i)=>({faces:[face(.12),...(i<12?[face(.88)]:[])]}));
test('stable host beats temporary guest and ambiguous overlays stay uncropped',()=>{
 assert.ok(f.host(frames,16/9).x<.2);
 assert.equal(f.host(frames.slice(0,10),16/9),null);
 const right=f.host(frames.slice(0,10),16/9,'right');
 assert.ok(right.x>.5&&right.x<.88&&right.x+right.w>=.88);
 assert.equal(f.host(frames,1),null);
 assert.equal(f.host(frames.map(()=>({faces:[face(.5)]})),16/9),null);
});
test('opposite framing retains action and removes host remainder',()=>{
 assert.ok(r.focus({x:0,w:.34},16/9,1.32)>.5);
 assert.ok(r.focus({x:.66,w:.34},16/9,1.32)<.5);
});
test('cluster overlapping clips and exclude sensitive titles, missing offsets and other VODs',()=>{
 const make=(offset,title='a good moment')=>({video_id:'12',view_count:20,vod_offset:offset,duration:25,title});
 const out=r.cluster([make(4),make(15),make(180,'leaked address'),make(null),make(210),{...make(400),video_id:'13'}],{id:'12'},4);
 assert.deepEqual(out.map(c=>[c.offset,c.votes]),[[4,2],[210,1]]);
 assert.equal(r.heading('LOL'),'');
});
test('skip earlier peak and preserve response time',()=>{
 const make=peak=>({peak,start:peak-9,end:peak+4,score:80,components:{responseSignal:true}});
 const out=r.rank([make(3),make(22),{...make(28),end:29}],{start:115,end:145,votes:2},100);
 assert.deepEqual(out.map(c=>c.peak),[22]);
});
test('no learning from small samples or missing data',()=>{
 const c={radar:true,export:{},components:{responseSignal:true},results:{views:1000,completion:99,comments:20}};
 assert.deepEqual(r.preference([c,c]),[0,0]);
 assert.deepEqual(r.preference([c,c,c]),[0,4]);
 assert.equal(r.review({layout:'camera',camera:{},warnings:['Stilstaand beeld gedetecteerd.']}),true);
 assert.equal(r.review({layout:'blur',warnings:[]}),true);
});

test('use the spoken action, keep short headlines on a single line',()=>{
 const {goldLines,captionsFor}=require('../lib/short-captions');
 const hook=r.headline([{start:0,end:3,text:'Four kills outside on match point.'}],0,5,'window massacre','Jynxzi');
 assert.equal(hook,'4 kills on match point');
 assert.equal(goldLines(hook).length,1);
 assert.equal(goldLines('window massacre').length,1);
 assert.equal(goldLines('This is a very long title with a lot of words').length,2);
 const lines=captionsFor({hook,start:0,end:10,captions:[],layout:'camera',titleStyle:'gold'}).preview;
 assert.equal(lines.length,1);assert.match(lines[0].text,/18E9FF/);
 assert.equal(r.headline([],0,20,'window massacre','Jynxzi'),'');
});

test('quiet screen requires real reaction evidence before it qualifies',()=>{
 const {reactions}=require('../lib/stream-review');
 const pick={start:0,end:15,peak:8,score:75,captions:[{start:1,end:3,text:'Listen.'},{start:7,end:9,text:'Really?'},{start:11,end:13,text:'Yes.'}],components:{audioChange:60}};
 const scene=Array(18).fill(.007);
 assert.equal(reactions([pick],frames,scene).length,1);
 assert.deepEqual(reactions([pick],[],scene),[]);
 assert.deepEqual(reactions([pick],frames,scene.map(()=>0)),[]);
 assert.deepEqual(reactions([{...pick,components:{}}],frames,scene),[]);
});

test('archive offsets use actual segment lengths and reject foreign references',()=>{
 const url='https://cdn.example/path/track.m3u8';
 const playlist=['#EXTM3U','#EXT-X-MAP:URI="init.mp4"','#EXTINF:9.5,','1.mp4','#EXTINF:8.25,','2.mp4'].join('\n');
 const {parts,init}=r.segments(playlist,url);
 assert.equal(init,'https://cdn.example/path/init.mp4');
 assert.deepEqual(parts.map(p=>[p.at,p.end]),[[0,9.5],[9.5,17.75]]);
 for(const foreign of ['https://other.example/1.mp4','file:///c:/1.mp4','http://cdn.example/1.mp4']){
  assert.throws(()=>r.segments(playlist.replace('1.mp4',foreign),url));
 }
 assert.throws(()=>r.segments(playlist+'\n#EXT-X-KEY:METHOD=AES-128',url));
});
test('do not invent titles for unrelated speech or reuse generic viewer labels',()=>{
 assert.equal(r.headline([{start:0,end:4,text:'I need food too.'}],0,5,'LOL','Host'),'');
 assert.equal(r.headline([],0,10,'1v3','Sam'),'Sam in a 1v3');
});

test('small overlays require repeated high confidence across the stream',()=>{
 const small=Array.from({length:20},(_,i)=>({faces:[{x:.12,y:.63,h:.075,score:.73}]}));
 assert.equal(f.host(small,16/9),null);
 small.forEach((s,i)=>{if(i%4===0)s.faces[0].score=.84});
 assert.ok(f.host(small,16/9).x<.2);
});
