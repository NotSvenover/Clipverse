'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {untouched}=require('./analysis-recovery');
const {runs,sourceAt}=require('../public/cut-order');
const {options}=require('./layers');
const quietSeconds=.35;

// Bundled CC0 recording, trimmed to 60 ms. Missing or damaged files must
// never generate a substitute or invalidate an existing sound layer.
function asset({get,save,DATA,disk}){
 const wav=fs.readFileSync(path.join(__dirname,'..','assets','sounds','replay.wav'));
 if(wav.length!==5804||wav.toString('ascii',36,40)!=='data'||wav.readUInt32LE(24)!==48000)return;
 const pcm=wav.subarray(44);
 const id='tick-'+crypto.createHash('sha256').update(wav).digest('hex');
 const previous=get(id,'music');
 if(previous){
  if(previous.trashedAt||previous.duration!==.06||!previous.file)return;
  const stat=fs.lstatSync(previous.file,{throwIfNoEntry:false});
  if(stat?.isFile()&&stat.size===wav.length&&wav.equals(fs.readFileSync(previous.file)))return previous;
  return;
 }
 const file=path.join(DATA,'uploads',crypto.randomUUID()+'.wav');
 const item={id,file,name:'Clipverse · Herhaling.wav',created:new Date().toISOString(),
  ...require('./music-beats').measureMusic(pcm,48000)};
 disk.check(wav.length);
 fs.writeFileSync(file,wav,{flag:'wx'});
 try{save('music',item);}
 catch(error){fs.rmSync(file,{force:true});throw error;}
 return item;
}

function slot(c){
 if(!untouched(c)||c.preset!=='viral-streamer'||c.storyEdit?.visual!=='replay'||c.storyEdit.manual||
    c.sourceAudio||c.reducedMotion||c.normalizeAudio===false||c.manual||c.private||c.privacyReview||
    c.sensitive||c.locked||c.uncertainSpeech||c.unresolved||c.dialoguePlan||c.narrative?.laughter||
    c.components?.laughter||c.keepOriginalEdit||(c.speed??1)!==1||Object.values(c.locks||{}).some(Boolean)||
    !Array.isArray(c.layers)||!Array.isArray(c.captions))return;
 const row=c.layers.find(l=>l.id==='story-replay');
 if(row?.kind!=='replay'||row.editorial_reason!=='requested_replay'||!row.enabled||!row.mute||
    !Number.isFinite(row.at)||row.at>359.9||row.duration<.95||c.layers.some(l=>l.manual||l.locked||
     l!==row&&(l.id!=='story-setup'||l.kind!=='text'||l.at+l.duration>row.at)))return;
 const parts=runs(c.segments?.length?c.segments:[c]),at=sourceAt(parts,row.at);
 if(!parts.some(p=>p.start<=row.seek&&row.seek+row.duration<at&&p.end>=at+row.duration-.001)||
    !c.captions.some(q=>Math.abs(q.end-at)<.001)||
    c.captions.some(q=>q.music||q.laugh||q.manual||q.gapAfter||q.checkText||q.uncertain||
     q.end>at+.001&&q.start<at+quietSeconds||q.words?.some(w=>w.end>at+.001&&w.start<at+quietSeconds)))return;
 return {at,position:row.at+.025};
}
async function add(c,storage,signal){
 const target=slot(c);
 if(!target)return false;
 const source=storage.get(c.sourceId,'source');
 if(!source?.file||!source.media?.audio||source.temporary||source.trashedAt||source.private||
    source.sensitive||source.privacyReview||source.liveWindow)return false;
 // A transcript gap alone does not establish silence. Check both channels
 // on the source clock and leave even quiet speech or an impact untouched.
 const bytes=Math.round(quietSeconds*8000)*4;
 const {data}=await require('./media').run(['-ss',String(target.at),'-i',source.file,
  '-t',String(quietSeconds),'-vn','-ac','2','-ar','8000','-f','s16le','pipe:1'],undefined,bytes+1024,undefined,signal);
 signal?.throwIfAborted();
 if(data.length!==bytes)return false;
 let power=0;
 for(let i=0;i<data.length;i+=2){
  const v=data.readInt16LE(i)/32768;
  if(Math.abs(v)>.012)return false;
  power+=v*v;
  // Check each half independently so quiet padding cannot mask speech.
  if((i+2)%(bytes/2)===0){
   if(power/(bytes/4)>.004**2)return false;
   power=0;
  }
 }
 const current=slot(c);
 if(current?.position!==target.position||current.at!==target.at)return false;
 const item=asset(storage);
 if(!item)return false;
 const row={kind:'sound',id:'story-click',editorial_reason:'requested_replay',assetId:item.id,
  credit:'Click · frosty ham (CC0)',cleared:true,at:target.position,duration:item.duration,
  volume:.16,fadeOut:.01};
 c.layers=options({layers:[...c.layers,row]}).layers;
 c.storyEdit={...c.storyEdit,reason:[c.storyEdit.reason,'Een korte klik markeert de herhaling.'].filter(Boolean).join(' ')};
 return true;
}
module.exports={add};
