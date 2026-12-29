// Pass one: find a turn in a conversation, independent of the old highlight score.
// Pass two: compare the full exchange with positive and ordinary contexts using MiniLM.
const examples=[
 'He asks an innocent question and gets an absurd unexpected answer. Wait, what?!',
 'A friend makes fun of him and he fires back with a savage comeback. Why would you say that?',
 'He asks for a favor and immediately gets rejected. No, absolutely not!',
 'He gets caught lying, contradicts himself and everyone starts laughing.',
 'He messes up, panics and everyone bursts out laughing at his mistake.',
 'They are talking about a serious accident, an injury, surgery or a death.',
 'They are ordering food, asking about prices or discussing what to buy.',
 'A fan says hello, asks for a photo or an autograph and says thank you.',
 'They are setting up the camera, fixing audio, testing the stream or talking to chat.',
 'They are advertising merchandise, a giveaway, a sponsor or a store opening.',
 'They are discussing plans, setting up a game or having an ordinary conversation.'
];
const junk=/\b(?:commercial break|be right back|sold out|discount code|tiktok shop|merch|spam it|pop[- ]?up|subscribe|license plate|giveaway|do you see us|can you hear me|turn the camera|how much is|shout out|sign the|can i get a (?:photo|selfie)|you want (?:sauce|to open)|anything else|welcome to)\b/i;
const reaction=/\b(?:what the (?:hell|fuck)|why (?:would|did) you|are you (?:serious|kidding)|you(?:'re| are) lying|no way|you just said|are you insane|you did what|shut up|oh my god|you can't be serious|are you stupid)\b/i;
const denial=/^(?:nah|hell no|absolutely not|no[,! ]+no|never|not a chance)\b/i;
const twist=/\b(?:but you|didn't you|you said|that is a lie|you're the one|you literally|because (?:you|he|she)|you just|it was you|i thought you)\b/i;
const abrupt=/\b(?:and|because|but|so|if|when|then|the|to|that|or|have|let me|wait|about to|gonna|i|you know what)[.,…]*$/i;
const max=a=>Math.max(0,...a);
const boundary=/\b(?:next (?:clip|round|question|challenge|video)|moving on|sponsored|promo code|phone number|home address|credit card|password|doxx?)\b/i;
function proposals(segments,laughs=[],duration,used=[],{fullSearch=false}={}){
 const out=[];
 for(let i=1;i<segments.length;i++){
  const r=segments[i],before=segments[i-1];
  if(r.start-before.end>1.8)continue;
  const laugh=max((laughs||[]).filter(l=>l.time>=r.start-.35&&l.time<r.end+1.4).map(l=>l.score));
  const refusal=denial.test(r.text)&&/\?/.test(before.text);
  const surprise=/^(?:wait,? )?what[!?]/i.test(r.text)&&/\b(?:ex|crashed|cheat|stole|married|broke|lied|dumped|forgot|mistake|accidentally)\b/i.test(before.text);
  const comeback=(twist.test(r.text)||/\bbecause\b/i.test(r.text)&&/\b(?:idiot|dumb|ass|stupid|clown|bro)\b/i.test(r.text+' '+(segments[i+1]?.text||'')))&&/\?/.test(before.text);
  const reveal=/\b(?:what happened|how did|why did|where did)\b/i.test(before.text)&&/\b(?:crashed|lied|stole|forgot|broke|dumped|cheated)\b/i.test(r.text);
  const reversal=/\b(?:i just want|i don't care|all i want)\b/i.test(r.text)&&/\b(?:funny|love you|big fan|what do you want)\b/i.test(before.text);
  if(!reversal&&!reveal&&!refusal&&!surprise&&!comeback&&!reaction.test(r.text)&&laugh<.21)continue;
  let a=i-1,z=i;
  if((reveal||comeback||reversal)&&segments[i+1]?.start-r.end<.7){
   while(z<i+5&&segments[z+1]?.start-segments[z].end<.7&&segments[z+1].end-r.end<9){
    z++;
    if(reaction.test(segments[z].text)||reveal&&z>=i+3&&/what[!?]/i.test(segments[z].text)||!reveal&&z>=i+2)break;
   }
  }
  // Include the prompt before a retort, and the second reaction before cutting.
  while(a>0&&r.start-segments[a].start<8&&r.start-segments[a-1].start<14&&
    segments[a].start-segments[a-1].end<1.6&&!/[?]/.test(segments[a].text)&&
    (r.start-segments[a].start<3.3||segments[a].text.split(/\s+/).length<5||/[?]/.test(segments[a-1].text)))a--;
  for(let j=z+1;j<segments.length;j++){
   const next=segments[j];
   if(next.start-segments[z].end>1.4||!fullSearch&&next.end-r.end>9)break;
   if(fullSearch&&(segments[z].chapterEnd||next.chapterStart||next.manual||boundary.test(next.text)))break;
   if(!reaction.test(next.text)&&!twist.test(next.text)&&!denial.test(next.text)&&!/^((oh|what|no|bro|wait)[!?,. ]|i swear|i'm sorry|i'm joking)/i.test(next.text)&&!abrupt.test(segments[z].text))break;
   z=j;
  }
  // A second setup can turn a reaction into a longer story. Don't cut before the reveal.
  const promise=/\b(?:i got news for you|i have news for you|wait until you see|but here's the thing)\b/i;
  let bridge=-1;
  for(let j=i;j<segments.length&&j<=z+2;j++){
   if(segments[j].start<=segments[z].end+2&&promise.test(segments[j].text)){bridge=j;break}
  }
  if(bridge>=0){
   let finish=-1;
   for(let j=bridge+1;j<segments.length;j++){
    const q=segments[j],previous=segments[j-1];
    if(!fullSearch&&q.end-segments[bridge].start>=24)continue;
    if(fullSearch&&(q.start-previous.end>2.6||q.end>duration||q.chapterStart||previous.chapterEnd||q.manual||boundary.test(q.text)||promise.test(q.text)))break;
    if(/^(?:let's go|no way|oh my god|are you serious|i can't believe)/i.test(q.text)){finish=j;break}
   }
   if(finish<0)continue;
   z=finish;
  }
  const lines=segments.slice(a,z+1),text=lines.map(q=>q.text).join(' ');
  if(fullSearch&&lines.some((q,k)=>q.manual||q.repetitionDetected||q.loopAdjusted||boundary.test(q.text)||k&&(q.chapterStart||lines[k-1].chapterEnd)))continue;
  const start=Math.max(0,segments[a].start-.12,segments[a-1]?.end||0);
  const end=Math.min(duration,segments[z+1]?.start??duration,Math.max(segments[z].end+.32,laugh>.21?r.end+1.2:0));
  if(end-start<4||end<segments[z].end-.06||junk.test(text)||abrupt.test(segments[z].text)||lines.some((q,k)=>k&&q.start-lines[k-1].end>2.6))continue;
  if(!refusal&&!reveal&&!comeback&&!reversal&&!surprise&&!/\b(?:why would you|are you kidding|what the hell|no way|you just said|are you serious)\b/i.test(text))continue;
  if(/\b(?:shut up|what the fuck)\b/i.test(text)&&!refusal&&!reveal&&!comeback&&!reversal&&!surprise)continue;
  if(used.some(([b,e])=>start<e&&end>b))continue;
  const kind=bridge>=0?'story':reversal?'reversal':reveal?'reveal':refusal?'refusal':surprise?'surprise':comeback?'comeback':laugh>=.21?'laugh':'reaction';
  out.push({start,end,peak:r.start,lines,text,kind,laugh,reply:r.text,prompt:segments[a].text});
 }
 return out;
}
function judge(p,sims,{levels,visuals}){
 const yes=max(sims.slice(0,5)),no=max(sims.slice(5)),margin=yes-no;
 const from=Math.floor(p.peak),until=Math.ceil(p.end);
 const motion=max(visuals.slice(from,until)),volume=max(levels.slice(from,until));
 const baseline=levels.slice(Math.floor(p.start),from);
 const ratio=volume/Math.max(.001,baseline.reduce((s,n)=>s+n,0)/Math.max(1,baseline.length));
 const laugh=p.laugh>=.21;
 if(!Number.isFinite(margin)||!volume||motion<.003||(!laugh&&ratio<.65)||(p.kind!=='story'&&(yes<.18||margin<-.035)))return null;
 if(p.kind==='reaction'&&!laugh&&margin<.025)return null;
 const score=Math.min(94,Math.round(62+margin*40+Math.min(7,ratio*3)+Math.min(6,motion*75)+(laugh?9:0)+(p.kind!=='reaction'?5:0)));
 return {score,margin:+margin.toFixed(3),motion:+motion.toFixed(3),ratio:+ratio.toFixed(2)};
}
async function review({segments,laughs,duration,used,levels,visuals,settings,signal,model,trace,fullSearch=false}){
 const list=proposals(segments,laughs,duration,used,{fullSearch});
 const vectors=await require('./semantic').compareContexts(list.map(p=>p.text),examples,settings,signal);
 const results=[];
 list.forEach((p,i)=>{
  const verdict=judge(p,vectors[i],{levels,visuals});
  if(!verdict){trace?.reject(p,'dialogue_evidence','evidence',{route:'dialogue'});return;}
  const learningAdjustment=model?.(p.end-p.start,p.laugh>=.21,p.lines,p.start)??0;
  results.push({start:p.start,end:p.end,peak:p.peak,score:verdict.score+learningAdjustment,learningAdjustment,captions:p.lines,quoteKey:p.text.toLowerCase(),categories:['Reaction'],components:{laughter:p.laugh,responseSignal:true},review4:{...verdict,kind:p.kind},explanation:'Dialoog en reactie gecontroleerd met MiniLM, geluid en beeld. Handmatig beoordelen.'});
 });
 const picks=[];
 for(const p of results.sort((a,b)=>b.score-a.score)){
  const other=picks.find(x=>x.end>p.start&&x.start<p.end);
  if(!other)picks.push(trace?trace.propose(p):p);
  else trace?.reject(p,'dialogue_overlap','evidence',{parent:other.selectionId});
 }
 return picks;
}
function agrees(text,heard){
 const terms=s=>s.toLowerCase().replace(/['’]/g,'').match(/[a-z0-9]+/g)||[];
 const target=terms(text),actual=terms(heard);
 const row=new Array(actual.length+1).fill(0);
 for(const word of target){
  let prev=0;
  for(let j=1;j<=actual.length;j++){
   const old=row[j];
   row[j]=word===actual[j-1]?prev+1:Math.max(old,row[j-1]);
   prev=old;
  }
 }
 return target.length>=4&&row.at(-1)>=target.length*.78;
}
async function recheck(candidate,source,transcribe,signal,trace){
 const reject=reason=>{trace?.reject(candidate,reason,'speech');return null;};
 const media=require('./media');
 const off=Math.max(0,candidate.start-1.6);
 const {data}=await media.run(['-ss',String(off),'-t',String(candidate.end+3.4-off),'-i',source.file,'-vn','-ar','16000','-ac','1','-f','f32le','pipe:1'],undefined,undefined,undefined,signal);
 const {samples}=media.audioFeatures(data);
 const heard=(await transcribe(samples,null,'en',[],false,signal)).map(c=>c.text).join(' ');
 if(!agrees(candidate.quoteKey,heard))return reject(heard.trim()?'speech_disagrees':'speech_missing');
 const groups=[];
 for(const q of candidate.captions){
  let g=groups.at(-1);
  if(!g||q.end-g.start>13){g={start:q.start,end:q.end,text:q.text};groups.push(g)}
  else{g.end=q.end;g.text+=' '+q.text}
 }
 const words=[];
 for(const g of groups){
  const start=Math.max(off,g.start-.65),end=Math.min(off+samples.length/16000,g.end+2.25);
  const [aligned]=await require('./alignment').align([{start,end,text:g.text,language:'en',timing:'estimated'}],samples,off,signal);
  if(!aligned.words?.length)return reject('alignment_missing');
  if(words.length&&aligned.words[0].start<words.at(-1).end-.05)return reject('alignment_overlap');
  words.push(...aligned.words);
 }
 if(!words.length)return reject('alignment_missing');
 // Reject a repeated reply aligned to the start of the next sentence.
 for(let i=2;i<words.length;i++){
  const norm=w=>w.text.toLowerCase().replace(/[^a-z]/g,'');
  if(norm(words[i])===norm(words[i-1])&&norm(words[i])===norm(words[i-2])&&
     words[i].start-words[i-1].end>.45)return reject('alignment_repetition');
 }
 const captions=[];
 for(let i=0;i<words.length;){
  const group=[words[i++]];
  while(i<words.length&&group.length<6&&!/[.!?]$/.test(group.at(-1).text)&&words[i].start-group.at(-1).end<.42)group.push(words[i++]);
  // A short interjection stretched across a pause belongs to the reply.
  const first=group[0];
  if(group.length>1&&/^(yeah|hey|oh|no|yes|so)[,.!]?$/i.test(first.text)&&first.end-first.start>1.1)
   first.start=first.end-.4;
  captions.push({start:group[0].start,end:group.at(-1).end,text:group.map(w=>w.text).join(' '),words:group,timing:'aligned',language:'en'});
 }
 const start=Math.max(0,words[0].start-.13),end=Math.min(source.media.duration,words.at(-1).end+.045);
 return {...candidate,start,end,peak:Math.max(start,Math.min(end,candidate.peak)),captions};
}
module.exports={proposals,judge,review,recheck,agrees};
