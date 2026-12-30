'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {untouched}=require('./analysis-recovery');
const {runs,sourceAt}=require('../public/cut-order');
const {options}=require('./layers');

// An original, non-musical mechanical tick. Short, damped impulses only.
// The ordinary local sound layer provides preview, mute, gain and removal.
function click(){
 const rate=8000,count=480,pcm=Buffer.alloc(count*2);
 for(let i=0;i<count;i++){
  const impulse=n=>n<0?0:Math.exp(-n/39)*(Math.sin(n*1.1)+.52*Math.sin(n*1.93));
  pcm.writeInt16LE(Math.round(11200*(impulse(i)+.33*impulse(i-99))),2*i);
 }
 const wav=Buffer.alloc(44+pcm.length);
 wav.write('RIFF',0);wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
 wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
 wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*2,28);wav.writeUInt16LE(2,32);
 wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(pcm.length,40);pcm.copy(wav,44);
 return {wav,pcm};
}
function asset({get,save,DATA,disk}){
 const {wav,pcm}=click();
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
  ...require('./music-beats').measureMusic(pcm)};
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
     q.end>at+.001&&q.start<at+.35||q.words?.some(w=>w.end>at+.001&&w.start<at+.35)))return;
 return {at,position:row.at+.075};
}
async function add(c,storage,signal){
 const target=slot(c);
 if(!target)return false;
 const source=storage.get(c.sourceId,'source');
 if(!source?.file||!source.media?.audio||source.temporary||source.trashedAt||source.private||
    source.sensitive||source.privacyReview||source.liveWindow)return false;
 // A transcript gap alone does not establish silence. Check both channels
 // on the source clock and leave even quiet speech or an impact untouched.
 const {data}=await require('./media').run(['-ss',String(target.at+.025),'-i',source.file,
  '-t','0.2','-vn','-ac','2','-ar','8000','-f','s16le','pipe:1'],undefined,8192,undefined,signal);
 signal?.throwIfAborted();
 if(data.length!==6400)return false;
 let power=0;
 for(let i=0;i<data.length;i+=2){
  const v=data.readInt16LE(i)/32768;
  if(Math.abs(v)>.012)return false;
  power+=v*v;
 }
 const current=slot(c);
 if(power/3200>.004**2||current?.position!==target.position||current.at!==target.at)return false;
 const item=asset(storage);
 if(!item)return false;
 const row={kind:'sound',id:'story-click',editorial_reason:'requested_replay',assetId:item.id,
  credit:'Clipverse · eigen klikgeluid',cleared:true,at:target.position,duration:item.duration,
  volume:.16,fadeOut:.01};
 c.layers=options({layers:[...c.layers,row]}).layers;
 c.storyEdit={...c.storyEdit,reason:[c.storyEdit.reason,'Een korte klik markeert de herhaling.'].filter(Boolean).join(' ')};
 return true;
}
module.exports={add};
