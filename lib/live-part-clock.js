'use strict';
const fs=require('node:fs');

// Only the local, finalized MP4 written by the live segmenter is eligible.
// Skip mdat, never decode samples and keep all allocations bounded per part.
const maxIndex=512*1024,maxSamples=16384;
function requireValue(ok,reason='malformed'){
 if(!ok)throw Object.assign(Error(reason),{reason});
}
function index(file){
 const fd=fs.openSync(file,'r');
 try{
  const stat=fs.fstatSync(fd);
  requireValue(stat.isFile()&&stat.size<=512*1024**2,'limit');
  function read(at,n){
   const b=Buffer.allocUnsafe(n);
   requireValue(fs.readSync(fd,b,0,n,at)===n,'incomplete');
   return b;
  }
  let movie,bytes=0,count=0;
  for(let at=0;at<stat.size;){
   requireValue(++count<=32,'limit');
   const header=read(at,8),n=header.readUInt32BE(),type=header.toString('latin1',4);
   requireValue(n>=8&&at+n<=stat.size,'incomplete');
   requireValue(type!=='moof'&&type!=='styp','fragmented');
   if(type==='moov'){
    requireValue(!movie&&n<=maxIndex,'limit');
    movie=read(at+8,n-8);
   }
   if(type==='mdat')bytes+=n-8;
   at+=n;
  }
  requireValue(movie,'incomplete');
  return {movie,bytes};
 }finally{fs.closeSync(fd)}
}

function children(b){
 const result=Object.create(null);
 let count=0;
 for(let at=0;at<b.length;){
  requireValue(++count<=128,'limit');
  const n=b.readUInt32BE(at),type=b.toString('latin1',at+4,at+8);
  requireValue(n>=8&&at+n<=b.length,'incomplete');
  requireValue(!result[type]||type==='trak','ambiguous');
  (result[type]??=[]).push(b.subarray(at+8,at+n));
  at+=n;
 }
 return result;
}
function clock(box){
 requireValue(box&&box[0]<=1,'unsupported');
 const unit=box.readUInt32BE(box[0]?20:12);
 const duration=box[0]?Number(box.readBigUInt64BE(24)):box.readUInt32BE(16);
 requireValue(unit>0&&duration>0&&duration<=180*unit,'timing');
 return {unit,duration};
}
// Support the normal 1x edit and optional leading empty edit (AAC priming,
// B frames). Multiple cuts, dwell edits and rate changes are ambiguous.
function edit(edts,movieScale,mediaScale){
 if(!edts)return {offset:0,from:0,to:Infinity};
 const b=children(edts).elst?.[0];
 requireValue(b&&b[0]<=1,'unsupported');
 const count=b.readUInt32BE(4),size=b[0]?20:12;
 requireValue((count===1||count===2)&&b.length===8+size*count,'unsupported');
 let from=0;
 for(let i=0;i<count;i++){
  const at=8+i*size;
  const duration=b[0]?Number(b.readBigUInt64BE(at)):b.readUInt32BE(at);
  const start=b[0]?Number(b.readBigInt64BE(at+8)):b.readInt32BE(at+4);
  requireValue(Number.isSafeInteger(start)&&duration>0&&duration<=180*movieScale&&b.readUInt32BE(at+size-4)===65536,'unsupported');
  if(i===count-1){
   requireValue(start>=0&&start<=180*mediaScale,'unsupported');
   return {offset:from-start/mediaScale,from,to:from+duration/movieScale};
  }
  requireValue(start===-1,'unsupported');
  from=duration/movieScale;
 }
}
function track(body,movieScale){
 const t=children(body),m=children(t.mdia[0]),type=m.hdlr[0].toString('latin1',8,12);
 const {unit,duration}=clock(m.mdhd[0]),trim=edit(t.edts?.[0],movieScale,unit);
 const table=children(children(m.minf[0]).stbl[0]),sz=table.stsz[0];
 const count=sz.readUInt32BE(8),fixed=sz.readUInt32BE(4);
 requireValue(count>0&&count<=maxSamples,'limit');
 requireValue(sz.length===(fixed?12:12+count*4));
 let bytes=fixed*count;
 if(!fixed)for(let i=0;i<count;i++)bytes+=sz.readUInt32BE(12+i*4);
 requireValue(bytes>0);
 // A normal fixed-rate stream typically has just one stts entry.
 const time=table.stts[0],composition=table.ctts?.[0];
 function runs(b,fn){
  const n=b.readUInt32BE(4);
  requireValue(n<=count&&b.length===8+n*8&&b[0]<=(b===time?0:1));
  let used=0;
  for(let i=8;i<b.length;i+=8){
   const size=b.readUInt32BE(i),delta=b[0]?b.readInt32BE(i+4):b.readUInt32BE(i+4);
   requireValue(size&&size+used<=count);
   fn(used,size,delta);
   used+=size;
  }
  requireValue(used===count);
 }
 let ticks=0,large=false;
 runs(time,(_,n,d)=>{
  requireValue(d>0);
  ticks+=n*d;
  if(d>.25*unit&&n<count)large=true;
 });
 requireValue(ticks===duration,'timing');
 if(composition)runs(composition,(_,n,d)=>requireValue(Math.abs(d)<10*unit));
 const gaps=[];
 if(large){
  const pts=new Float64Array(count);
  let dts=0;
  runs(time,(i,n,d)=>{for(let j=i;j<i+n;j++){pts[j]=dts;dts+=d}});
  if(composition){
   runs(composition,(i,n,d)=>{for(let j=i;j<i+n;j++)pts[j]+=d});
   pts.sort();
  }
  // Require a stable cadence on both sides, away from edit boundaries.
  // Single stretched frames, missing audio and uncertain VFR are not proof.
  const step=i=>pts[i]-pts[i-1];
  for(let i=3;i<count-2;i++){
   if(step(i)<=.25*unit)continue;
   const normal=step(i-1),tolerance=Math.max(1,normal*.04);
   if(!normal||step(i)-normal<=.25*unit||
      [i-2,i+1,i+2].some(j=>Math.abs(step(j)-normal)>tolerance))continue;
   if(pts[i-3]/unit+trim.offset<trim.from||pts[i+2]/unit+trim.offset>=trim.to)continue;
   requireValue(gaps.length<32,'limit');
   gaps.push({start:(pts[i-1]+normal)/unit+trim.offset,end:pts[i]/unit+trim.offset});
  }
 }
 return {type,gaps,bytes};
}

function inspect(file,duration){
 try{
  requireValue(Number.isFinite(duration)&&duration>0&&duration<=180,'limit');
  const {movie,bytes}=index(file),boxes=children(movie);
  requireValue(!boxes.mvex,'fragmented');
  requireValue(boxes.trak?.length===2,'tracks');
  const movieClock=clock(boxes.mvhd[0]);
  requireValue(Math.abs(movieClock.duration/movieClock.unit-duration)<=.5,'timing');
  const tracks=boxes.trak.map(t=>track(t,movieClock.unit));
  const video=tracks.find(t=>t.type==='vide'),audio=tracks.find(t=>t.type==='soun');
  requireValue(video&&audio,'tracks');
  requireValue(video.bytes+audio.bytes===bytes,'incomplete');
  const gaps=video.gaps.filter(v=>v.start>0&&v.end<duration&&audio.gaps.some(a=>
   Math.abs(a.start-v.start)<=.08&&Math.abs(a.end-v.end)<=.08));
  return {status:'checked',gaps};
 }catch(error){
  // Optional evidence must never prevent an otherwise playable capture.
  return {status:'unknown',reason:error.reason||(error instanceof RangeError?'incomplete':'unreadable'),gaps:[]};
 }
}
module.exports={inspect};
