'use strict';

// Proposals only. sequence-evidence.collect owns the final checks for ASR,
// boundaries, coverage, privacy, room for the reaction and moving pictures.
// Link a repeated, newly introduced detail to a question about that same
// detail. A high price and an unrelated surprised voice are insufficient.
const amount=/(?:[$€£]\s?\d[\d.,]*|\b(?:\d[\d.,]*|hundred|thousand|million) (?:dollars?|euros?|pounds?|bucks?)\b)/i;
const object=/\b(?:box|case|chest|bag|package|packet|pack|parcel|envelope|container|suitcase|wallet|crate|gift|present|bundle|kit|backpack)\b/i;
const opening=/\b(?:open(?:ing|ed)?|unbox(?:ing|ed)?|unpack(?:ing|ed)?|unwrap(?:ping|ped)?|rip(?:ping|ped)?) (?:the |an? |your |up |this |that |my )?(?:it|this|that|one|up|box|case|pack(?:age)?|bag|present|gift|envelope)\b/i;
const found=/\b(?:it has|there['’]s|there is|there are|(?:it|this)(?:['’]s| has) got|it comes with|they put|they added)\b/i;
const why=/\b(?:why|how come|what (?:is|are)|what['’]s|who put|who needs)\b.*\?$/i;
const expressive=/\b(?:holy|wow|whoa|no way|oh my|unreal|insane|that['’]s crazy|you.re kidding|i love|i hate|that is wild|this is (?:fire|amazing|wild))\b/i;
const complete=l=>l&&/[.?!]["'’”)]?$/.test(l.text);
const nextPart=/\b(?:different|unrelated|next|another|before (?:we|you|i)|ad break|sponsor|new (?:topic|game|round))\b/i;
const hit=(l,re)=>l&&re.test(l.text);
const stop=(lines,a,b)=>a>b||a<0||b>=lines.length||!complete(lines[b])||
 lines.slice(a,b+1).some((l,i)=>l.excluded||l.sensitive||l.privacyReview||l.manual||hit(l,nextPart)||
  (i&&(l.chapterStart||lines[a+i-1].chapterEnd||l.start-lines[a+i-1].end>2.05)));
const between=(lines,a,b,fn)=>{
 for(let i=a;i<=Math.min(lines.length-1,b);i++)if(fn(lines[i],i))return i;
 return -1;
};
const detail=l=>(l.terms||[]).filter(t=>t.length>=4&&/^[a-z]+$/.test(t)&&
 !/^(?:comes|have|with|does|even|added|from|thing|stuff|inside|sick|real|this|same|what|some|such|will|first|there|open|them|many|cool|money|nice|pretty|maybe|never|beautiful|little|crazy|something|different|weird|only)$/.test(t));

// Check the actual word clock. A cue can start before three seconds but
// introduce its subject much later. Never infer it from a later reaction.
function openingText(lines,start,anchor){
 const from=Math.max(0,lines[start-1]?.end??0,lines[start].start-.12);
 return lines.slice(start,anchor+1).flatMap(l=>l.words||[])
  .filter(w=>w.start>=from&&w.end<=from+3).map(w=>w.text).join(' ');
}
function surprise(lines,i){
 const anchor=lines[i];
 if(!hit(anchor,amount)||!complete(anchor)||anchor.text.includes('?'))return;
 // Include the line naming the object and an adjacent invitation to look.
 let first=i;
 if(!hit(anchor,object)){
  if(!hit(lines[i-1],object)||anchor.start-lines[i-1].end>.85)return;
  first--;
 }
 const subject=first;
 if(hit(lines[first-1],/^(?:look at (?:this|that)|check (?:this|that) out|watch this)[.!]$/i)&&
  lines[first].start-lines[first-1].end<.55)first--;
 if(lines[first].start<anchor.start-3||!object.test(openingText(lines,first,i)))return;
 const action=between(lines,i,i+6,l=>hit(l,opening));
 if(action<0||lines[action].start-anchor.end>6)return;
 const known=new Set(lines.slice(first,action+1).flatMap(detail));
 for(let k=action+1;k<lines.length&&lines[k].start-lines[action].end<=10;k++){
  if(!hit(lines[k],found)||!complete(lines[k])||lines[k].text.includes('?'))continue;
  const terms=detail(lines[k]).filter(t=>!known.has(t));
  if(!terms.length)continue;
  const reply=between(lines,k+1,k+7,l=>hit(l,why)&&detail(l).some(t=>terms.includes(t)));
  if(reply<0||lines[reply].end-lines[k].end>9)continue;
  let last=reply;
  while(last+1<lines.length&&lines[last+1].end-lines[reply].end<=4&&
    hit(lines[last+1],expressive)&&complete(lines[last+1]))last++;
  if(!lines.slice(k+1,last+1).some(l=>hit(l,expressive))||stop(lines,first,last))continue;
  return {first,turn:k,reply,last,attempt:action,kind:'unexpected-feature',wide:true,
   context:lines.slice(subject,i+1).map(l=>l.text).join(' '),curiosity:lines[action].text,
   share:'Een prijzige verpakking blijkt een onverwacht detail te hebben',
   note:'Bekijk of je eerst het voorwerp ziet, daarna het detail en de reactie. Controleer het genoemde bedrag.'};
 }
}

// A public thank-you is only the setup. The return must be an explicit
// dedication, a named and numbered reveal, then a completed acknowledgement.
const quantity=/\b(?:\d+|ten|twenty|fifty|hundred|thousand)\s+(?:gifted|donated|subs|memberships|gifts)\b/i;
const dedication=/\b(?:this (?:one['’]s|one is|is) for you|dedicate (?:it|this|this one) to you)\b/i;
const thanks=/\b(?:thank(?:s| you)|appreciate (?:it|you))\b/i;
const serial=/\b(\d{1,5}) (?:out of|of) (\d{1,5})\b/i;
const cheer=/\b(?:let['’]?s go|no way|we did it|amazing|wow|insane|unbelievable)\b/i;

function dedicationReturn(lines,i){
 if(!hit(lines[i],quantity)||!complete(lines[i]))return;
 const mark=between(lines,i+1,i+16,l=>hit(l,dedication)&&complete(l));
 if(mark<0||lines[mark].start-lines[i].end>18)return;
 const earlier=lines.slice(Math.max(0,i-16),i);
 if(hit(lines[i],thanks)&&earlier.some(l=>hit(l,quantity)&&lines[i].start-l.end<18))return;
 const count=between(lines,mark+1,mark+6,l=>hit(l,serial)&&complete(l));
 if(count<0||lines[count].start-lines[mark].end>10)return;
 const [,a,b]=lines[count].text.match(serial);
 if(+a<1||+b<+a||lines[count].text.includes('?'))return;
 const terms=detail(lines[count]);
 if(!terms.length||!lines.slice(mark+1,count).some(l=>detail(l).some(t=>terms.includes(t))))return;
 const reaction=between(lines,count+1,count+4,l=>hit(l,cheer)&&complete(l));
 if(reaction<0)return;
 const last=between(lines,reaction+1,reaction+4,l=>hit(l,thanks)&&complete(l));
 if(last<0||lines[last].end-lines[count].end>9||stop(lines,i,last))return;
 // An unfinished count can explain why the numbered result is the payoff.
 // Keep this short adjacent setup as a whole. Never borrow a partial word.
 const lead=lines[i-1];
 const ongoing=hit(lead,/\b(?:one more|last|remaining|left)\b.{0,30}\b(?:number(?:ed)?|pack|pull|card|attempt|chance)s?\b/i)&&
  complete(lead)&&lead.end<=lines[i].start&&lines[i].start-lead.end<.35&&lines[i].start-lead.start<2.8;
 const first=ongoing?i-1:i;
 if(first<i&&stop(lines,first,last)||!quantity.test(openingText(lines,first,i)))return;
 return {first,turn:count,reply:reaction,last,stakes:mark,kind:'dedicated-reveal',wide:true,
  context:lines[i].text.match(quantity)[0],curiosity:lines[mark].text,
  share:'Een kijker geeft iets en krijgt een onthulling terug',
  note:'Houd het bedankje en het getoonde resultaat samen. Controleer namen en getallen tegen beeld en geluid.'};
}

function propose(lines,i){
 return surprise(lines,i)||dedicationReturn(lines,i);
}
module.exports={propose};
