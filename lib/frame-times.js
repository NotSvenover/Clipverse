'use strict';
const media=require('./media');

// Inspect compressed packets on the same zero-based clock as browserCopy.
// B-frames arrive in decode order. Only presentation timestamps drive seeks.
const limit=1536;
function timestamps(data){
 const report=data.toString('utf8');
 const base=report.match(/^#tb 0: (\d+)\/(\d+)/m);
 if(!base||!Number(base[1])||!Number(base[2]))throw Error('Geen bruikbare beeldklok.');
 const stamps=new Set();
 let count=0;
 for(const line of report.split(/\r?\n/)){
  if(!line.startsWith('0,'))continue;
  const pts=Number(line.split(',',3)[2]);
  if(!Number.isSafeInteger(pts))continue;
  if(++count>=limit)throw Error('Te veel beelden voor een nauwkeurige stap.');
  if(pts>=0)stamps.add(Math.round(pts*Number(base[1])*1e6/Number(base[2]))/1e6);
 }
 return [...stamps].sort((a,b)=>a-b);
}
async function frameTimes(file,at,duration,signal){
 const from=Math.max(0,at-1);
 const read=async (bounds,packets=limit)=>{
  const {data}=await media.run(['-v','error','-copyts','-start_at_zero','-ss',String(from),...bounds,
   '-i',file,'-map','0:V:0','-c','copy','-frames:v',String(packets),'-f','framecrc','pipe:1'],
   undefined,256*1024,undefined,signal);
  return timestamps(data);
 };
 let times=await read(['-t','4']);
 let through=duration;
 if(from+4<duration){
  // The last packets at a time limit can include a future reference picture
  // without its earlier B-frames. Keep one second of look-ahead in reserve.
  const safe=times.findLast(t=>t<=from+3);
  if(safe>at)through=safe-1e-6;
  else{
   // Cross a long hold with a bounded number of extra packets so the
   // next picture is available even when it follows its references.
   const packets=Math.min(limit,times.length+64);
   times=await read([],packets);
   through=from+3;
  }
 }
 if(!times.length)throw Error('Geen beeld gevonden.');
 return {from,through,times};
}
module.exports={frameTimes,timestamps};
