'use strict';
// A decoder loop inside a good transcript must not replace unrelated
// dialogue. Work on one bounded, internal gap of an unedited recording.
const key=text=>text.toLowerCase().match(/[a-z]+/g)??[];
function repeated(rows){
 if(rows.some(c=>!/^[a-z.,!?…\s]+$/i.test(c.text)))return;
 const tokens=rows.flatMap(row=>key(row.text));
 if(tokens.length>=7&&tokens[0].length>=2&&tokens[0].length<=10&&tokens.every(t=>t===tokens[0]))return tokens[0];
}
function isolated(candidate,kept){
 const raw=candidate.captions;
 if(!candidate.narrative||candidate.segments?.length||candidate.manual||candidate.locks?.captions||
    !Array.isArray(raw)||!kept.length||raw.length<=kept.length||raw.length>500)return;
 if(raw.some((c,i)=>!Number.isFinite(c.start)||!Number.isFinite(c.end)||c.end<=c.start||
    i&&raw[i-1].end>c.start+.001||c.manual||c.sensitive||c.privacyReview||c.blocked||c.translated||
    c.language!=='en'||typeof c.text!=='string'||c.words?.some(w=>w.manual||w.sensitive||w.privacyReview)))return;
 const included=new Set(kept);
 const first=raw.findIndex(c=>!included.has(c)),last=raw.findLastIndex(c=>!included.has(c));
 if(first<1||last>=raw.length-1||last-first+1!==raw.length-kept.length||
    raw.slice(first,last+1).some((c,i)=>included.has(c)||c.chapterEnd||c.chapterStart||
     i&&c.start-raw[first+i-1].end>.2))return;
 const token=repeated(raw.slice(first,last+1));
 const start=raw[first].start,end=raw[last].end;
 if(!token||start<candidate.start||end>candidate.end||end-start<.5||end-start>4.5||
    end-start>(candidate.end-candidate.start)/3)return;
 return {start,end,token,first};
}

// The exact count of rapid repeated syllables is unreliable. Collapse
// only acoustically confirmed bursts. Leave the uncertain count for review.
async function repair(gap,kept,audio,decoded,signal,check=require('./alignment').repeatBursts){
 const {start,end,token,first}=gap;
 signal?.throwIfAborted();
 if(!decoded.length||decoded.some(c=>c.language!=='en'||c.manual||c.sensitive||c.privacyReview||
    c.translated||!Number.isFinite(c.quality)||c.quality<.8||typeof c.text!=='string')||
    repeated(decoded)!==token||Math.abs(audio.length/16000-(end-start))>.025)return kept;
 const spans=await check(token,audio,signal);
 signal?.throwIfAborted();
 if(!spans||spans.length<2||spans.length>8||spans.some((s,i)=>
   !Number.isFinite(s.start)||!Number.isFinite(s.end)||s.start<0||s.end-s.start<.15||
   s.end>end-start+.001||i&&spans[i-1].end>s.start))return kept;
 const text=token[0].toUpperCase()+token.slice(1)+'…';
 const rows=spans.map(s=>{
  const a=start+s.start,b=Math.min(end,start+s.end);
  return {start:a,end:b,text,language:'en',repetitionDetected:true,timing:'estimated',
   words:[{text,start:a,end:b,checkText:true,estimated:true}]};
 });
 return [...kept.slice(0,first),...rows,...kept.slice(first)];
}
module.exports={isolated,repair};
