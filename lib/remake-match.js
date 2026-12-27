'use strict';
// Match local evidence on separate clocks. A reference is never a render input.
const hz=25, fps=4, pixels=8*6, soundTolerance=.15;
const round=n=>Math.round(n*1000)/1000;
const median=xs=>xs.sort((a,b)=>a-b)[Math.floor(xs.length/2)];
function envelope(bytes){
 const samples=8000/hz;
 const levels=new Float32Array(Math.floor(bytes.length/2/samples));
 for(let i=0;i<levels.length;i++){
  let total=0;
  for(let j=0;j<samples;j++)total+=bytes.readInt16LE(2*(i*samples+j))**2;
  levels[i]=Math.log(1+Math.sqrt(total/samples));
 }
 return levels;
}

// A moving sound envelope tolerates volume changes. A second, independent
// search compares the spatial pattern of low-resolution luminance samples.
// Flat audio and still scenes cannot establish where an event took place.
function* windows(a,b,kind){
 const image=kind==='image',rate=image?fps:hz,width=image?pixels:1;
 const n=Math.min(Math.round(rate*1.6),Math.floor(a.length/width))*width;
 const stride=width*Math.round(.4*rate),hits=[];
 if(n<width*rate||b.length<n)return hits;
 const sum=new Float64Array(b.length+1),sq=new Float64Array(b.length+1);
 for(let i=0;i<b.length;i++){sum[i+1]=sum[i]+b[i];sq[i+1]=sq[i]+b[i]*b[i];}
 for(let i=0;i<=a.length-n;i+=stride){
  if(i%(stride*8)===0)yield;
  let avg=0,variance=0,change=0;
  for(let j=0;j<n;j++)avg+=a[i+j]/n;
  for(let j=0;j<n;j++){
   variance+=(a[i+j]-avg)**2;
   if(j>=width)change+=Math.abs(a[i+j]-a[i+j-width]);
  }
  if(variance<n*(image?36:.04)||change<n*(image?3:.04)||!image&&avg<3)continue;
  const found=[];
  for(let j=0;j<=b.length-n;j+=width){
   const total=sum[j+n]-sum[j],v=sq[j+n]-sq[j]-total*total/n;
   if(v<n*(image?36:.04)||!image&&total/n<3)continue;
   let dot=0;
   for(let k=0;k<n;k++)dot+=(a[i+k]-avg)*b[j+k];
   const score=dot/Math.sqrt(variance*v);
   if(score<(image?.962:.84))continue;
   if(image){
    let motion=0;
    for(let k=width;k<n;k++)motion+=Math.abs(b[j+k]-b[j+k-width]);
    if(motion<3*n)continue;
   }
   found.push({offset:round((j-i)/(width*rate)),score:round(score)});
  }
  const selected=[];
  for(const candidate of found.sort((x,y)=>y.score-x.score)){
   if(candidate.score<found[0].score-.06||selected.length===4)break;
   if(!selected.some(c=>Math.abs(c.offset-candidate.offset)<.35))selected.push(candidate);
  }
  if(selected.length)hits.push({kind,start:i/width/rate,end:(i+n)/width/rate,selected});
 }
 return hits;
}
const tokens=text=>String(text??'').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
function dialogue(a,b){
 const lookup=new Map(),hits=[];
 for(const line of b){
  const key=tokens(line.text).join(' ');
  if(!lookup.has(key))lookup.set(key,[]);
  lookup.get(key).push(line);
 }
 for(const line of a){
  const words=tokens(line.text);
  if(words.length<4||new Set(words).size<4||words.join('').length<12)continue;
  const alternatives=(lookup.get(words.join(' '))||[]).filter(s=>Math.abs(s.end-s.start-(line.end-line.start))<.65);
  if(alternatives.length)hits.push({kind:'dialogue',start:line.start,end:line.end,quote:line.text.slice(0,120),
   selected:alternatives.slice(0,4).map(s=>({offset:round(s.start-line.start),score:1}))});
 }
 return hits;
}
function boundary(left,right,ref,original){
 const mid=(left.end+right.start)/2;
 const x=Math.round(left.offset*hz),y=Math.round(right.offset*hz);
 const first=Math.max(0,Math.floor((mid-1)*hz)),last=Math.min(ref.length,Math.ceil((mid+1)*hz));
 // Locate the change of offset. Differences remove a fixed gain adjustment.
 // Without a decisive envelope change use the midpoint and flag for review.
 const delta=(a,i)=>a[i]-a[i-1];
 let best=0,at=mid,cost=0,worst=0;
 for(let i=first+1;i<last;i++){
  const d=delta(ref,i);
  if(i+x<=0||i+y<=0||i+x>=original.length||i+y>=original.length)continue;
  cost+=Math.abs(delta(original,i+x)-d)-Math.abs(delta(original,i+y)-d);
  if(cost<best){best=cost;at=(i+1)/hz;}
  worst=Math.max(worst,cost);
 }
 return best< -1.5&&cost-best>1.5&&worst-best>2?at:mid;
}
function combine(hits,ref,original){
 // Keep multiple plausible offsets. Group only neighboring, mutually
 // consistent pieces. Missing stretches stay visible instead of disappearing.
 const runs=[];
 for(const hit of hits.sort((a,b)=>(a.start+a.end)-(b.start+b.end))){
  const last=runs.at(-1),first=hit.selected[0];
  const same=last&&hit.selected.find(c=>Math.abs(c.offset-last.offset)<=.26);
  if(last&&same&&hit.start-last.end<=1.5){
   last.hits.push(hit);
   last.end=Math.max(last.end,hit.end);
   if(hit.kind==='sound')last.offset=same.offset;
  }else runs.push({start:hit.start,end:hit.end,offset:first.offset,hits:[hit]});
 }
 for(const [i,run] of runs.entries()){
  const prev=runs[i-1];
  if(!prev)continue;
  if(run.start-prev.end>1.5)continue;
  const at=boundary(prev,run,ref.levels,original.levels);
  if(at>prev.start&&at<run.end)prev.end=run.start=at;
 }
 if(runs[0]?.start<=1)runs[0].start=0;
 if(runs.length&&ref.duration-runs.at(-1).end<=1)runs.at(-1).end=ref.duration;
 return runs;
}
// A succession of small steps can move a long way from the first window.
// Inspect the whole run, including windows outside the winning median bin.
// For repeated footage use the nearest occurrence to this particular choice.
function soundBounds(hits,offset,origin){
 let min=Infinity,max=-Infinity;
 for(const hit of hits){
  if(hit.kind!=='sound')continue;
  const nearest=hit.selected.reduce((a,b)=>Math.abs(a.offset-offset)<=Math.abs(b.offset-offset)?a:b);
  min=Math.min(min,nearest.offset);
  max=Math.max(max,nearest.offset);
 }
 return {min:round(origin+min),max:round(origin+max)};
}
function choices(run,original){
 const bins=[];
 for(const hit of run.hits){
  for(const candidate of hit.selected){
   let bin=bins.find(b=>Math.abs(b.offset-candidate.offset)<=.26);
   if(!bin){bin={offset:candidate.offset,items:[]};bins.push(bin);}
   bin.items.push({...candidate,kind:hit.kind,at:round(hit.start),quote:hit.quote});
  }
 }
 return bins.filter(bin=>bin.items.length>=Math.ceil(.55*run.hits.length))
  .sort((a,b)=>b.items.length-a.items.length).map(({items})=>{
   const sound=items.filter(item=>item.kind==='sound');
   const offset=median((sound.length?sound:items).map(x=>x.offset)),base=offset+original.start;
   const start=round(Math.max(original.start,base+run.start)),end=round(Math.min(original.start+original.duration,base+run.end));
   if(round(end-start)<.04||Math.abs((run.end-run.start)-(end-start))>.27)return null;
   const evidence=[...new Set(items.map(item=>item.kind))].map(kind=>{
    const subset=items.filter(item=>item.kind===kind);
    const {at,quote}=subset[0];
    return {kind,at,quote,count:subset.length,similarity:round(median(subset.map(item=>item.score)))};
   });
   const strong=evidence.length>1||sound.length>=3&&evidence.find(e=>e.kind==='sound').similarity>=.92;
   const option={start,end,evidence,confidence:strong?'strong':'review'};
   if(sound.length){
    const bounds=soundBounds(run.hits,offset,original.start);
    option.soundBounds=bounds;
    const spread=round(bounds.max-bounds.min);
    if(spread>soundTolerance){
     option.soundDriftMs=Math.round(spread*1000);
     option.confidence='review';
    }
   }
   return option;
  }).filter(Boolean).slice(0,4);
}
function conflict(primary,other,origin){
 // A swapped soundtrack or a different matching quote can identify two
 // different events. Never switch clocks back and forth to force a result.
 for(const a of primary){
  const center=(a.start+a.end)/2;
  for(const b of other){
   if(Math.abs((b.start+b.end)/2-center)>.21)continue;
   if(a.selected.some(x=>b.selected.some(y=>Math.abs(x.offset-y.offset)<.4)))continue;
   const describe=hit=>({kind:hit.kind,at:round(origin+hit.start+hit.selected[0].offset)});
   return {at:round(center),first:describe(a),other:describe(b)};
  }
 }
}
function* search(reference,source){
 const ref={levels:[],frames:[],lines:[],...reference};
 const original={start:0,levels:[],frames:[],lines:[],...source};
 const sound=yield* windows(ref.levels,original.levels,'sound');
 const images=yield* windows(ref.frames,original.frames,'image');
 const speech=dialogue(ref.lines,original.lines);
 const disagreement=conflict(sound,[...images,...speech],original.start)||conflict(images,speech,original.start);
 if(disagreement)return [{start:0,end:ref.duration,choices:[],conflict:disagreement}];
 const runs=combine([...sound,...images,...speech],ref,original);
 const spans=[];
 let cursor=0;
 for(const run of runs){
  const start=round(run.start),end=round(run.end);
  if(start>cursor)spans.push({start:cursor,end:start,choices:[]});
  if(start<cursor||end<=start||end>ref.duration+.001)return [{start:0,end:ref.duration,choices:[]}];
  const options=choices(run,original);
  if(options.length>1)for(const option of options)option.confidence='review';
  const span={start,end,choices:options};
  // The cut finder can trim a sound-only run to less than one sampled frame.
  // Windows centred entirely in adjacent scenes cannot establish that insert.
  // Keep the gap and its evidence explicit, without moving either neighbour.
  if(options.length&&round(end-start)<1/fps&&run.hits.every(h=>h.kind==='sound')){
   const anchors=run.hits.map(h=>round((h.start+h.end)/2));
   if(!anchors.some(at=>at>=start&&at<end)){
    span.unverified={reason:'no-local-anchor',anchors,candidates:options};
    span.choices=[];
   }
  }
  spans.push(span);
  cursor=end;
 }
 if(cursor<round(ref.duration))spans.push({start:cursor,end:round(ref.duration),choices:[]});
 return spans;
}
function match(reference,source){
 const task=search(reference,source);
 for(let result;;){
  result=task.next();
  if(result.done)return result.value;
 }
}
// Allow capture, queue and cancellation callbacks to run during large searches.
async function matchLocal(reference,source,signal){
 const task=search(reference,source);
 for(let result;;){
  signal.throwIfAborted();
  result=task.next();
  if(result.done)return result.value;
  await new Promise(resolve=>setImmediate(resolve));
 }
}
module.exports={envelope,match,matchLocal,dialogue,soundTolerance};
