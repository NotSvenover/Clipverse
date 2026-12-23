// Detect a complete setup and reversal even when the speaker stays deadpan.
function punchlines(rows,duration,creator='',used=()=>false){
 const out=[],host=creator.trim().split(' ')[0].replace(/\+$/,'');
 function add(first,last,peak,kind,hook,score){
  const captions=rows.slice(first,last+1).filter(r=>r.text&&!r.laugh).map(r=>{
   if(kind!=='Quiz'||!/^capital \w+[,?]?$/i.test(r.text)||r.words?.length!==2)return r;
   const [q,a]=r.words,mid=q.start+(a.start-q.start)*.7;
   return {...r,text:'Capital of '+a.text.replace(/[,?]$/,'')+'?',words:[{...q,end:mid},{text:'of',start:mid,end:a.start},{...a,text:a.text.replace(/[,?]$/,'')+'?'}]};
  });
  if(!captions.length||captions.some((r,i)=>i&&r.start-captions[i-1].end>3.5))return;
  const lead=/^[A-Z][a-z]+, /.test(captions[0].text) ? .44 : .15;
  // Show the actual play before the commentary if the preceding speech has finished.
  const play=kind==='Zelfcorrectie'?Math.min(3,Math.max(0,captions[0].start-(rows[first-1]?.end||0))):0;
  const start=Math.max(0,captions[0].start-Math.max(lead,play));
  const next=rows[last+1];
  const end=Math.min(duration,next?.laugh?rows[last+2]?.start??Infinity:next?.start??Infinity,
    Math.max(captions.at(-1).end+.35,peak+.65));
  if(!Number.isFinite(end-start)||end-start<5||end-start>180||end<peak||used(start,end))return;
  if(/\b(?:sponsored|promo code|phone number|home address|subscribe)\b/i.test(captions.map(c=>c.text).join(' ')))return;
  out.push({start,end,peak,captions,kind,hook,score,...(kind==='Quiz'?{dialogueContrast:true,prompt:'How fast did you know the answer?'}:{})});
 }
 for(const [i,r] of rows.entries()){
  if(!r.text)continue;
  // A concrete criticism followed by an immediate reversal about the same quantity.
  const ammo=r.text.match(/\breload(?:ing)?\b.*?\b(\d{1,3}) (?:bullets|rounds)\b/i);
  const next=rows[i+1];
  if(ammo&&next?.text&&next.start-r.end<1.5&&/\b(?:actually|wait|never mind)\b.*\bnot be enough\b/i.test(next.text)&&next.text.match(/\b\d+\b/)?.[0]===ammo[1]){
   const prior=rows[i-1],after=rows[i+2];
   const lead=prior?.text&&/\bkill\b/i.test(prior.text)&&r.start-prior.end<1.5;
   const reply=after?.text&&after.start-next.end<1&&/\?$/.test(after.text);
   add(i-Number(!!lead),i+1+Number(!!reply),next.start,'Zelfcorrectie','Why reload with '+ammo[1]+' bullets left?',19);
  }
  // Mixed-up orders need both the correction and a genuine response.
  if(/\b(?:order|we[’']ll do|can i get|let me get)\b/i.test(r.text)&&/\b(?:burger|sandwich|fries|milkshake)\b/i.test(r.text)){
   const replies=rows.slice(i+1,i+15).filter(x=>x.start-r.start<22);
   const correction=replies.find(x=>/\b(?:i meant|i mean|my bad|sorry i meant)\b/i.test(x.text));
   const response=replies.find(x=>x.start>=correction?.end&&/\b(?:what the|bro what|you can.t|no way)\b/i.test(x.text));
   if(correction&&response&&response.start-correction.end<=3){
    add(i,rows.indexOf(response),correction.start,'Verspreking','Ordering '+(/sandwich/i.test(r.text)?'a sandwich':'lunch')+' shouldn’t be this hard',18);
   }
  }
  // A geography quiz with a country for an answer and a recorded reaction.
  const quiz=r.text.match(/^capital (?:of )?(France|Italy|Spain|Germany|England|Japan|Canada|Australia)\b/i);
  if(quiz&&/^(?:France|Italy|Spain|Germany|England|Japan|Canada|Australia|USA|Brazil)[.!?]*$/i.test(next?.text||'')&&next.start-r.start<4){
   const later=rows.slice(i+2,i+12).filter(x=>x.start-next.end<6);
   const laugh=later.find(x=>x.laugh);
   if(laugh){
    const tag=later.find(x=>x.start>laugh.start&&x.end-laugh.start<3&&/\?$/.test(x.text));
    const first=/^all right/i.test(rows[i-1]?.text||'')?i-1:i;
    const last=rows.indexOf(tag||laugh);
    add(first,last,laugh.start,'Quiz','They asked for the capital of '+quiz[1],20);
   }
  }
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
