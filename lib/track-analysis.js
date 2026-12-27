'use strict';
const fs=require('node:fs');
const {sharedWork}=require('./source-acquisition');

function identity(track){
 if(!track?.file)throw Error('Deze track staat niet meer in je muzieklijst.');
 const s=fs.statSync(track.file,{bigint:true});
 if(!s.isFile()||!s.size)throw Error('Dit muziekbestand is niet leesbaar.');
 return [track.id,track.file,s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join('|');
}

// Existing soundtracks are immutable. Recompute just their timing metadata
// when requested, even if an earlier decoder returned no beats. A concurrent
// edit to the name or an existing montage remains independent of this work.
function create({get,save,enqueue,readMusic}){
 const requests=sharedWork();
 return function analyze(id,signal){
  const before=get(id,'music'),token=identity(before);
  const check=()=>{
   const current=get(id,'music');
   if(identity(current)!==token)throw Error('Het muziekbestand is gewijzigd. Kies het opnieuw.');
   return current;
  };
  return requests.join(token,signal,work=>enqueue(async()=>{
   work.throwIfAborted();
   check();
   const timing=await readMusic(before.file,work,{effect:before.duration<1});
   work.throwIfAborted();
   const current=check();
   const result={...current,...timing};
   save('music',result);
   return result;
  },undefined,'edit'));
 };
}
module.exports={create};
