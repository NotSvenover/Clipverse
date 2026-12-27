'use strict';
const {privacyRisk}=require('./privacy-cues');
const {timedWords}=require('./short-captions');
const guarded=r=>!r||r.manual||r.locked||r.locks?.captions||r.blocked||r.sensitive||r.privacyReview;
const finite=Number.isFinite;

// Read up to 165 ms before and 60 ms after the cut in the existing
// analysis block. A decaying transient can prompt a replay. An ASR boundary
// may include a quiet or unvoiced syllable.
function fading(samples,end,wordEnd,phase){
 const cut=Math.round(end*16000)-phase,rms=[];
 for(let i=-16;i<6;i++){
  const at=cut+i*160;
  let power=0;
  for(let j=at;j<at+160;j++)power+=samples[j]**2;
  rms.push(Math.sqrt(power/160));
 }
 if(!rms.every(finite))return false;
 const peak=Math.max(...rms.slice(4,12)),i=rms.indexOf(peak);
 if(i<4||(cut+(i-16)*160)/16000<wordEnd||peak<.05||peak<4*Math.max(...rms.slice(i-4,i)))return false;
 const before=(rms[14]+rms[15])/2,after=(rms[19]+rms[20]+rms[21])/3;
 return Math.min(...rms.slice(14))>.006&&Math.max(...rms.slice(14))<peak*.45&&
  Math.max(...rms.slice(i+1))<peak*.65&&after<before*.85;
}

// Candidate, rows, sound, chapters and samples share the local block clock.
// Interruptions and source duration use the source clock. Return plain text
// only, never source content, a suggested extension or a replacement cue.
function review({candidate,rows,samples,sound,chapters,breaks,offset,source}={}){
 if(candidate?.narrative?.sequence!=='comeback'||guarded(candidate)||candidate.segments?.length||
    candidate.chapterEnd||candidate.narrative.ending||candidate.narrative.gaps?.length||
    guarded(source)||source.liveWindow||source.temporary||!source.media?.audio||!finite(source.media.duration)||
    !finite(offset)||offset<0||!(samples instanceof Float32Array)||
    ![rows,sound,chapters,breaks].every(Array.isArray))return;
 const {start,end}=candidate;
 if(!finite(start)||start<0||!finite(end)||end-start<5||
    rows.some((r,i)=>!finite(r?.start)||!finite(r.end)||r.start<0||r.end<=r.start||
     i&&r.start<rows[i-1].end-1e-6||typeof r.text!=='string'||!r.text.trim()||
     r.words!=null&&(!Array.isArray(r.words)||r.words.some(w=>typeof w?.text!=='string'||!w.text.trim()))))return;
 const i=rows.findIndex(r=>r?.start>=end-1e-6),last=rows[i-1],next=rows[i];
 if(!last||!next||Math.abs(last.end-end)>1e-6||last.start<start||next.start>end+.05||
    next.end>samples.length/16000||offset+next.end>source.media.duration||
    rows.some(r=>r.end>start&&r.start<next.end&&(guarded(r)||r.chapterEnd||r.chapterStart||r.words?.some(guarded)))||
    chapters.some(c=>!finite(c?.left)||!finite(c.right)||c.left<0||c.right<c.left||c.left<=next.end&&c.right>=start)||
    breaks.some(b=>!finite(b?.start)||!finite(b.end)||b.start<0||b.end<=b.start||b.start<=offset+next.end&&b.end>=offset+start)||
    privacyRisk(rows,{start,end:next.end}))return;
 if([last,next].some(r=>!['aligned','duration'].includes(r.timing)||r.language!=='en'||r.sparse||
    r.checkText||r.loopAdjusted||r.repetitionDetected||!r.words?.length||
    r.words.some(w=>w.checkText||w.estimated)||!timedWords(r)))return;
 if(next.words[0].start<end+.06||next.words[0].start>end+.25)return;
 const index=Math.floor(end/.48),near=[sound[index-1],sound[index]];
 if(near.some((s,j)=>!finite(s?.time)||Math.abs(s.time-(index+j)*.48)>.01||s.time>=samples.length/16000||
    ![s.clapping,s.smack,s.music,s.gunshot,s.noise,s.static,s.shout,s.scream,s.yell,s.gasp].every(v=>finite(v)&&v>=0&&v<=1)||
    Math.max(s.music,s.gunshot,s.noise,s.static,s.shout,s.scream,s.yell,s.gasp)>=.1)||
    !near.some(s=>Math.max(s.clapping,s.smack)>=.5))return;
 // Check both 10 ms phases so a burst split between bins remains visible.
 if([0,80].some(phase=>fading(samples,end,last.words.at(-1).end,phase)))
  return 'Luister naar de laatste halve seconde. Mogelijk kapt de knip een kort geluid af. Laat de volgende zin buiten de clip.';
}
module.exports={review};
