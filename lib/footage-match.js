'use strict';
// A source locator, not a cut list. All times are relative to the beginning
// of their own file. Never persist PCM, infer a VOD origin or edit captions.
const media=require('./media');
const path=require('node:path');
const {setImmediate:yieldTick}=require('node:timers/promises');
const hz=50,rate=8000,frame=rate/hz,slab=16384,maxFrames=hz*48*3600;
const round=n=>Math.round(n*1000)/1000;

// Keep one 20 ms RMS value per frame, even when a pipe read splits a sample.
// The only large allocation is the envelope (720 kB per hour of audio).
async function read(file,signal){
 signal?.throwIfAborted();
 if(typeof file!=='string'||!file||/^[a-z][a-z0-9+.-]+:|^[\\/]{2}/i.test(file))throw Error('Kies een lokaal mediabestand.');
 const chunks=[];
 let n=0,count=0,power=0,carry,deadline=performance.now()+8;
 const consume=async stream=>{
  for await(let bytes of stream){
   signal?.throwIfAborted();
   if(carry){bytes=Buffer.concat([carry,bytes]);carry=undefined;}
   const end=bytes.length-bytes.length%2;
   if(end<bytes.length)carry=bytes.subarray(end);
   for(let p=0;p<end;p+=2){
    const sample=bytes.readInt16LE(p);
    power+=sample*sample;
    if(++count<frame)continue;
    if(n>=maxFrames)throw Error('Het audiospoor is langer dan 48 uur.');
    if(n%slab===0)chunks.push(new Float32Array(slab));
    chunks[chunks.length-1][n%slab]=Math.log1p(Math.sqrt(power/frame));
    n++;power=0;count=0;
   }
   if(performance.now()>=deadline){await yieldTick();deadline=performance.now()+8;}
  }
 };
 await media.run(['-loglevel','error','-nostats','-filter_threads','1','-threads:a','1',
  '-i',path.resolve(file),'-map','0:a:0','-vn','-sn','-dn','-ac','1',
  '-af','aresample=8000:async=1:first_pts=0','-ar',String(rate),'-f','s16le','pipe:1'],
  undefined,undefined,undefined,signal,false,undefined,consume);
 signal?.throwIfAborted();
 if(carry)throw Error('Onvolledig audiospoor.');
 const levels=new Float32Array(n);
 for(let i=0;i<chunks.length;i++){
  levels.set(chunks[i].subarray(0,Math.min(slab,n-i*slab)),i*slab);
  if(i%32===31){await yieldTick();signal?.throwIfAborted();}
 }
 return {levels,hz,duration:n/hz+count/rate};
}

// Pearson correlation on independent file clocks. For two centred,
// normalised windows, squared distance equals 2*(1-correlation).
const minimum=.9,margin=.06,limit=2*(1-minimum+margin);
const block=10,tile=4096,probeBatch=128;
function probe(a,from,width){
 let mean=0,variance=0,change=0,active=0;
 for(let k=0;k<width;k++){
  mean+=a[from+k];
  if(k){
   const step=Math.abs(a[from+k]-a[from+k-1]);
   change+=step;
   if(step>.06)active++;
  }
 }
 mean/=width;
 const q=new Float64Array(width),order=[];
 for(let k=0;k<width;k++){
  q[k]=a[from+k]-mean;
  variance+=q[k]*q[k];order.push(k);
 }
 if(!(variance>width*.05&&change>width*.055&&active>width*.12))return;
 order.sort((x,y)=>Math.abs(q[y])-Math.abs(q[x]));
 const norm=Math.sqrt(variance),scaled=Float64Array.from(order,k=>q[k]/norm);
 // Use disjoint 200 ms blocks only as a lower bound. Keep any partial
 // final block in the exact comparison, not in this early rejection.
 const averages=[],keys=[];
 for(let i=0;i+block<=width;i+=block){
  let sum=0;
  for(let k=0;k<block;k++)sum+=q[i+k]/norm;
  keys.push(averages.length);averages.push(sum/block);
 }
 keys.sort((x,y)=>Math.abs(averages[y])-Math.abs(averages[x]));
 const offsets=Uint16Array.from(keys,k=>k*block),means=Float64Array.from(keys,k=>averages[k]);
 // Fast-changing noise can cancel almost entirely when averaged. If the
 // blocks retain less than half the loss budget, go straight to exact loss.
 const useBlocks=block*averages.reduce((sum,v)=>sum+v*v,0)>limit/2;
 return {from,order,scaled,offsets,means,useBlocks,best:-1,runner:-1,position:-1};
}

// Still consider every 20 ms offset, including all potential runners-up.
// For each block, n*mean(delta)^2 <= sum(delta^2). Skip only if that lower
// bound already exceeds the competing-match budget. The small extra allowance
// covers roundoff of block sums reset every tile for levels in [0,11].
// Survivors always use the original per-frame loss, order and thresholds.
function scan(p,b,start,length,stats,coarse){
 const {order,scaled,offsets,means}=p;
 let {best,position,runner}=p;
 const width=order.length;
 for(let j=0;j<length;j++){
  const energy=stats[3*j+1];
  if(!(energy>width*.05))continue;
  const avg=stats[3*j],scale=stats[3*j+2],maxLoss=limit*energy;
  if(coarse){
   const bound=(maxLoss+.00001)/block;
   let lower=0;
   for(let k=0;k<offsets.length;k++){
    const diff=coarse[j+offsets[k]]-avg-means[k]*scale;
    lower+=diff*diff;
    if(lower>bound)break;
   }
   if(lower>bound)continue;
  }
  const i=start+j;
  let loss=0;
  for(let k=0;k<width;k++){
   const delta=b[i+order[k]]-avg-scaled[k]*scale;
   loss+=delta*delta;
   if(loss>maxLoss)break;
  }
  if(loss>maxLoss)continue;
  const score=Math.min(1,1-loss/(2*energy));
  if(score>best){
   if(i-position>hz*.4)runner=best;
   best=score;position=i;
  }else if(i-position>hz*.4&&score>runner)runner=score;
  // Even a perfect later match cannot resolve two nearly identical copies.
  if(runner>1-margin)break;
 }
 p.best=best;p.position=position;p.runner=runner;
}

// Share rolling statistics across a batch of anchors. Keep the original
// rolling sum order across tile boundaries and bound scratch space to
// about 130 KiB regardless of VOD duration.
async function sweep(b,width,queries,cache,signal){
 if(!queries.length)return;
 const size=Math.min(tile,b.length-width+1);
 const stats=new Float64Array(size*3),coarse=new Float64Array(size+width);
 let sum=0,square=0,deadline=performance.now()+7;
 for(let k=0;k<width;k++){sum+=b[k];square+=b[k]*b[k];}
 for(let start=0;start<=b.length-width;start+=size){
  const n=Math.min(size,b.length-width+1-start);
  for(let j=0;j<n;j++){
   const i=start+j;
   if(i){
    const add=b[i+width-1],drop=b[i-1];
    sum+=add-drop;square+=add*add-drop*drop;
   }
   const avg=sum/width,energy=square-sum*avg;
   stats[3*j]=avg;stats[3*j+1]=energy;stats[3*j+2]=Math.sqrt(energy);
  }
  let pooled=0,bounded=true;
  for(let k=0;k<n+width-1;k++){
   const v=b[start+k];
   if(!(v>=0&&v<=11)){bounded=false;break;}
   if(k<block)pooled+=v;
   else pooled+=v-b[start+k-block];
   if(k>=block-1)coarse[k-block+1]=pooled/block;
  }
  let live=false;
  for(const p of queries){
   if(p.runner>1-margin)continue;
   scan(p,b,start,n,stats,bounded&&p.useBlocks?coarse:null);
   if(p.runner<=1-margin)live=true;
   if(performance.now()>=deadline){
    await yieldTick();signal?.throwIfAborted();deadline=performance.now()+7;
   }
  }
  if(!live)break;
 }
 for(const p of queries){
  if(p.runner<=1-margin&&p.best>=minimum&&p.best-p.runner>=margin)
   cache.set(p.from,{at:p.from,to:p.position,score:p.best});
 }
}

// A single replaced word can hide inside an otherwise strong anchor.
// Check the payoff itself at the proven offset, without a second search.
function sameBeat(a,b,i,j,count){
 let x=0,y=0,xx=0,yy=0,xy=0;
 for(let k=0;k<count;k++){
  const u=a[i+k],v=b[j+k];
  x+=u;y+=v;xx+=u*u;yy+=v*v;xy+=u*v;
 }
 xx-=x*x/count;yy-=y*y/count;
 return xx>count*.0025&&yy>count*.0025&&xy-x*y/count>.75*Math.sqrt(xx*yy);
}

const delta=h=>h.to-h.at;
// Speech timestamps can lead a cut by a few 20 ms frames. Only resolve
// that boundary when both sides are unique, the intervening frames each
// belong to exactly one side, and the original payoff is fully accounted for.
async function cutPeak(a,b,key,first,last,width,beat,centre,seek){
 const guard=Math.round(hz*.12);
 if(centre.at!==key||key-width<first||key+guard+width>last)return;
 const left=await seek(key-width);
 if(!left||left.score<.97)return;
 const before=delta(left),after=delta(centre);
 if(after-before<=guard||after-before>hz*20)return;
 // A constant gain difference is additive in the log-RMS envelope.
 function gain(from,end,offset){
  let sum=0;
  for(let i=from;i<end;i++)sum+=a[i]-b[i+offset];
  return sum/(end-from);
 }
 const lead=gain(left.at,key,before),tail=gain(key+guard,key+width,after);
 if(Math.abs(lead-tail)>.3)return;
 let cut=key;
 for(let i=key;i<key+guard;i++){
  const l=Math.abs(a[i]-b[i+before]-lead)<.4,r=Math.abs(a[i]-b[i+after]-tail)<.4;
  if(l===r||l&&cut!==i)return;
  if(l)cut++;
 }
 if(cut===key||cut===key+guard)return;
 const right=await seek(cut);
 if(!right||right.score<.97||delta(right)!==after)return;
 const joined=Float32Array.from({length:beat},(_,i)=>b[key+i+(key+i<cut?before:after)]);
 if(!sameBeat(a,joined,key,0,beat)||!sameBeat(a,b,cut-beat,cut-beat+before,beat)||
    !sameBeat(a,b,cut,right.to,beat))return;
 return {left,right};
}

function consistent(hits,width,gapLimit){
 let independent=1,previous=hits[0];
 for(let i=1;i<hits.length;i++){
  const h=hits[i],prev=hits[i-1],jump=delta(h)-delta(prev);
  if(h.to<=prev.to||jump< -6||jump>hz*20||h.at-prev.at>gapLimit)return 0;
  if(Math.abs(jump)>6&&h.at-prev.at<.8*width)return 0;
  if(h.at-previous.at>=width){independent++;previous=h;}
 }
 return independent;
}

function query(reference,original,range){
 const a=reference?.levels,b=original?.levels;
 const {start,end,peak}=range||{};
 if(![reference,original].every(x=>x?.levels instanceof Float32Array&&x.hz===hz&&Number.isFinite(x.duration)&&
    x.duration>=x.levels.length/hz&&x.duration<(x.levels.length+1)/hz)||
    ![start,end,peak].every(Number.isFinite)||start<0||peak<start||peak>=end||end-start<6||
    end>reference.duration+.001)return null;
 const first=Math.round(start*hz),last=Math.min(a.length,Math.round(end*hz));
 const width=Math.min(190,Math.floor((last-first)/2)),key=Math.max(first,Math.min(last-1,Math.round(peak*hz)));
 if(width<149||b.length<width)return null;
 const at=t=>Math.max(first,Math.min(last-width,Math.round(t)));
 const beat=Math.ceil(hz*.65),post=Math.min(last-key,beat);
 const offsets=new Set([at(key-width/2),at(key),at(key-width+post)]);
 const primary=[...offsets];
 const steps=Math.min(20,Math.max(3,Math.ceil((last-first-width)/(.8*width))));
 const stride=(last-first-width)/steps;
 if(last-first>=3*width&&last-first<4*width)offsets.add(at(first+width));
 for(let i=0;i<=steps;i++)offsets.add(at(first+stride*i));
 return {start,end,peak,first,last,width,key,beat,post,at,offsets,primary,stride};
}

async function resolve(reference,original,query,cache,seek){
 const {start,end,peak,first,last,width,key,beat,post,at,offsets,stride}=query;
 const a=reference.levels,b=original.levels;
 const hits=Array.from(offsets,t=>cache.get(t)).filter(Boolean);
 async function check(t){
  const hit=await seek(t);
  if(hit)hits.push(hit);
 }
 const setback=Math.round(.75*width);
 // A cut right at the start or end can invalidate the boundary probe.
 for(const t of [first+setback,last-width-setback]){
  const edge=t===first+setback?first:last-width;
  if(hits.some(h=>Math.abs(h.at-edge)<=width)||offsets.has(t))continue;
  offsets.add(t);await check(t);
 }
 hits.sort((x,y)=>x.at-y.at);
 if(hits.length<2)return null;
 const left=hits[0],right=hits.at(-1);
 if(left.at-first>width||last-right.at-width>width||right.at-left.at<width)return null;
 // A long clip's regular grid can land on several edits in a row.
 // Look between those probes. Never treat a larger gap as proof.
 const gapLimit=Math.max(width*3.5,stride*2.1);
 const coarse=hits.slice();
 for(let i=1;i<coarse.length;i++){
  const l=coarse[i-1].at,r=coarse[i].at;
  if(r-l<=gapLimit)continue;
  for(const t of [at((r+l)/2),at(l+setback),at(r-setback)]){
   if(offsets.has(t))continue;
   offsets.add(t);
   const count=hits.length;
   await check(t);
   if(hits.length!==count&&t-l<=gapLimit&&r-t<=gapLimit)break;
  }
 }
 hits.sort((x,y)=>x.at-y.at);
 const required=last-first>=width*3?3:2;
 if(consistent(hits,width,gapLimit)<required)return null;
 // Use the nearest verified window on each side rather than sliding the
 // whole dialogue by a single offset across an edit.
 const centre=hits.filter(h=>h.at<=key&&h.at+width>=key+post)
  .sort((x,y)=>Math.abs(x.at+width/2-key)-Math.abs(y.at+width/2-key))[0];
 const confidence=hits.reduce((s,h)=>s+h.score,0)/hits.length;
 if(!centre||confidence<.935)return null;
 const position=Math.min(key,centre.at+width-beat);
 let mapped=peak+delta(centre)/hz;
 if(centre.score<.92||!sameBeat(a,b,position,position+delta(centre),beat)){
  // The cut cannot stand in for missing context on either side.
  if(left.at+width>key||right.at<=key)return null;
  const cut=await cutPeak(a,b,key,first,last,width,beat,centre,seek);
  if(!cut)return null;
  // Keep the original aggregate score, but only report verified windows.
  hits.splice(hits.indexOf(centre),1);
  for(const h of [cut.left,cut.right])if(!hits.some(other=>other.at===h.at))hits.push(h);
  hits.sort((x,y)=>x.at-y.at);
  if(consistent(hits,width,gapLimit)<required)return null;
  mapped=cut.right.to/hz;
 }
 const result={start:round(start+delta(left)/hz),end:round(end+delta(right)/hz),
  peak:round(mapped),confidence:round(confidence),
  hits:hits.map(h=>({reference:h.at/hz,original:h.to/hz,score:round(h.score)}))};
 if(result.start<0||result.end>original.duration+.001||result.peak<result.start||result.peak>=result.end)return null;
 return result;
}

// The cache lives for one pair of envelopes and one width, after the VOD's
// current mutes and gaps have been applied. Never reuse it across calls.
async function locateMany(reference,original,ranges,signal){
 signal?.throwIfAborted();
 const results=new Array(ranges.length).fill(null),groups=new Map();
 for(const [index,range] of ranges.entries()){
  const item=query(reference,original,range);
  if(!item)continue;
  if(!groups.has(item.width))groups.set(item.width,[]);
  groups.get(item.width).push({index,item});
 }
 for(const [width,group] of groups){
  const cache=new Map();
  async function find(starts){
   let probes=[];
   for(const from of starts){
    if(cache.has(from))continue;
    cache.set(from,null);
    const p=probe(reference.levels,from,width);
    if(p)probes.push(p);
    if(probes.length===probeBatch){
     await sweep(original.levels,width,probes,cache,signal);
     probes=[];
    }
   }
   await sweep(original.levels,width,probes,cache,signal);
   await yieldTick();signal?.throwIfAborted();
  }
  async function seek(t){
   signal?.throwIfAborted();
   if(!cache.has(t))await find([t]);
   return cache.get(t);
  }
  // Seek payoffs before spending time on the wider dialogue. Each anchor
  // has an independent best and runner-up on the full original clock.
  await find(group.flatMap(({item})=>item.primary));
  const candidates=group.filter(({item})=>item.primary.some(t=>cache.get(t)));
  if(!candidates.length)continue;
  await find(candidates.flatMap(({item})=>[...item.offsets]));
  for(const {index,item} of candidates){
   signal?.throwIfAborted();
   results[index]=await resolve(reference,original,item,cache,seek);
  }
 }
 return results;
}

async function locate(reference,original,range,signal){
 return (await locateMany(reference,original,[range],signal))[0];
}
module.exports={read,locate,locateMany};
