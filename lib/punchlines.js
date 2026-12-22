// Detect a complete setup and reversal even when the speaker stays deadpan.
function punchlines(rows,duration,creator='',used=()=>false){
 const out=[],host=creator.trim().split(' ')[0].replace(/\+$/,'');
 function add(first,last,peak,kind,hook,score){
  const captions=rows.slice(first,last+1).filter(r=>r.text&&!r.laugh);
  if(!captions.length||captions.some((r,i)=>i&&r.start-captions[i-1].end>3.5))return;
  const lead=/^[A-Z][a-z]+, /.test(captions[0].text) ? .44 : .15;
  const start=Math.max(0,captions[0].start-lead);
  const next=rows[last+1];
  const end=Math.min(duration,next?.laugh?rows[last+2]?.start??Infinity:next?.start??Infinity,
    Math.max(captions.at(-1).end+.35,peak+.65));
  if(!Number.isFinite(end-start)||end-start<5||end-start>180||end<peak||used(start,end))return;
  if(/\b(?:sponsored|promo code|phone number|home address|subscribe)\b/i.test(captions.map(c=>c.text).join(' ')))return;
  out.push({start,end,peak,captions,kind,hook,score});
 }
 for(const [i,r] of rows.entries()){
  if(!r.text)continue;
  if(/\b(?:is|was|would be) (?:just )?like (?:me|getting|being|going|having)\b/i.test(r.text)){
   const finish=rows.slice(i,i+4).find(x=>x.text&&/\b(?:never|who cares|don.t even|wouldn.t|not going|don.t care)\b/i.test(x.text));
   if(finish&&finish.end-r.start<14){
    let first=i;
    while(first>0&&i-first<3&&rows[first-1].text&&r.start-rows[first-1].start<9&&
     /\b(?:said|response|reply|banned|cheating|asked|told|replied)\b/i.test(rows[first-1].text))first--;
    const story=rows.slice(first,i+1).map(x=>x.text).join(' ');
    const ban=story.match(/\b([A-Z][a-z]+) (?:got|was) banned\b/);
    const endIndex=rows.indexOf(finish,i);
    const tag=rows[endIndex+1];
    const extra=tag?.start-finish.end<=1.5&&/^(?:so )?who cares[?!.]*$/i.test(tag.text);
    add(first,endIndex+Number(!!extra),finish.start,'Vergelijking',ban?host+' reacts to '+ban[1]+' getting banned':host+' heard the wildest comparison',24);
   }
  }
 }
 for(const [i,mark] of rows.entries()){
  if(!mark.laugh)continue;
  let a=i;
  while(a>0&&rows[a-1].text&&mark.start-rows[a-1].start<12)a--;
  const before=rows.slice(a,i),line=before.at(-1);
  if(!line)continue;
  const locate=re=>before.findLastIndex(r=>re.test(r.text));
  const self=locate(/\bI (?:went|flew|drove|tried|thought|paid|spent)\b.*\b(?:and|but|only to)\b.*\b(?:catfish(?:ed)?|scammed|lost|robbed|arrested|kicked out|rejected|failed)\b/i);
  if(self>=0&&mark.start-before[self].end<2.5){
   add(a+Math.max(0,self-4),i-1,mark.start,'Zelfspot',host+' tells on himself',19);
  }
  const ask=locate(/what do you call (?:a|an|the) /i);
  if(ask>=0&&ask<before.length-1&&before.slice(ask+1).some(r=>/!$/.test(r.text))){
   const last=line.text.match(/^(?:okay|so|well),$/i)?i-2:i-1;
   // Include the first brief response; stop before a repeat or explanation.
   const reply=rows[i+1];
   const response=reply?.text&&reply.end-mark.start<3.2&&/^(?:so )?(?:i (?:got|get|don't get)|you got|no way|wait|that's|that was|oh my|are you)/i.test(reply.text);
   add(a+ask,response?i+1:last,Math.min(mark.start,rows[last].end),'Woordgrap',host+' hears a riddle',20);
  }
  const tease=locate(/look at (?:the|his|her|your) \w+|you (?:look|sound) like|you.re (?:a |an )?(?:terrible|bad|awful)/i);
  if(tease>=0&&before.slice(tease+1).some(r=>/\b(?:that.s my|you should see|so do you|at least|your own|says the)\b/i.test(r.text))){
   add(a+tease,i-1,mark.start,'Gevat antwoord','He had a comeback ready',22);
  }
 }
 return out;
}
module.exports={punchlines};
