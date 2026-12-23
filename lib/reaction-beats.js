// Discover a setup, a reversal and a reply before considering any external picture.
// Search vocabulary is fixed locally, never derived from private speech.
const rules=[
 {open:/\b(gingerbread|cookies?|biscuits?)\b/i,turn:/\b(beheaded|decapitated|bit (?:his|her) head|eaten his head|ripped (?:his|her) head)\b/i,
  follow:/\b(eyes|head|legs|arms|buttons)\b/i,close:/\b(?:decorations|best bit|best part|delicious|tastes good|worth it)\b/i,
  theme:'cookie',hook:'That cookie deserved better \u{1F62D}',accent:'cookie,better',reason:'Een onschuldige snack krijgt een slachtoffer en een verdediging.'},
 {open:/\b(take|pick|choose) a card\b/i,turn:/\b(?:broke|broken|froze|frozen|lost|cut out|disconnected|turned off)\b.*\b(?:camera|screen|video|call)\b|\b(?:camera|screen|video|call)\b.*\b(?:broke|froze|died|disconnected)\b/i,
  follow:/\b(?:ace|king|queen|jack|spades|hearts|diamonds|clubs|card)\b/i,close:/\b(?:hello|where did|still there|hear me|gone)\b/i,
  theme:'vanish',hook:'Only one thing disappeared during this trick',accent:'one,disappeared',reason:'Een kaarttruc verandert in een onbedoelde verdwijntruc.'},
 {open:/\b(stopped|watching|looking at us|pulled over|pulled up)\b/i,lead:/\b(?:handicap(?:ped)?|disabled|parking|parked)\b/i,turn:/\b(?:start|started|pretend|fake|had to|need to)\b.*\blimp(?:ing)?\b/i,
  close:/\b(?:scary|crazy|close|oh my god|terrified|got away)\b/i,theme:'limp',hook:'He had a backup plan for that parking spot',accent:'backup,parking',reason:'De oplossing voor de parkeerplek maakt de situatie erger.'},
 {open:/\b(where did|where is|has anyone seen|can you see)\b/i,turn:/\b(?:vanished|disappeared|not there|left the call)\b/i,close:/\b(?:hello|seriously|wait|come back)\b/i,
  theme:'vanish',hook:'He picked the worst time to disappear',accent:'worst,disappear',reason:'Een oproep blijft onbeantwoord.'}
];
function discover(rows,duration){
 const picks=[];
 for(const [i,r] of rows.entries()){
  if(!r.text||r.laugh)continue;
  for(const rule of rules){
   const open=r.text.match(rule.open);if(!open)continue;
   const near=rows.slice(i+1,i+23).filter(x=>x.start-r.start<22);
   const turn=near.find(x=>rule.turn.test(x.text||''));
   if(!turn||turn.start-r.start>14||rule.lead&&!near.some(x=>x.start<turn.start&&rule.lead.test(x.text)))continue;
   const follow=rule.follow?near.find(x=>x.start>=turn.end&&rule.follow.test(x.text)):turn;
   if(!follow)continue;
   const reply=near.find(x=>x.start>=follow.end&&rule.close.test(x.text));
   if(!reply||reply.start-follow.end>6)continue;
   const after=near.slice(near.indexOf(reply)+1,near.indexOf(reply)+4);
   const last=after.find(x=>x.laugh&&x.start-reply.end<4)??reply;
   const j=rows.indexOf(last,i),start=Math.max(0,r.start-.12);
   const end=Math.min(duration,rows[j+1]?.start??duration,last.end+(last.laugh?1.05:1.27));
   if(end-start<6||end-start>26)continue;
   const captions=rows.slice(i,j+1).filter(x=>!x.laugh&&x.text);
   const beat=rule.theme==='vanish'?follow:turn;
   picks.push({start,end,peak:turn.start,subject:open[0],hook:rule.hook,hookAccent:rule.accent,kind:'Visuele reactie',
    turnEvidence:turn.text,replyEvidence:reply.text,shareReason:rule.reason,strength:27,captions,
    reference:{theme:rule.theme,after:beat.start},laughEnd:last.laugh?last.end:undefined});
  }
 }
 return picks;
}
function intent(c){
 if(c.reference)return c.reference;
 if(c.cutaway||c.kind==='Referentiegrap'||c.kind==='Absurd voorstel'||!c.dialogueContrast)return;
 const cue=c.captions.find(x=>x.start>=c.peak-.1&&x.end<c.end-1.6);
 if(!cue)return;
 const theme=/\b(?:lying|prove it|never said|liar|not true)\b/i.test(cue.text)?'bluff':
  /\b(?:are you serious|no way|you.re kidding)\b/i.test(cue.text)?'shock':
  /\b(?:awkward|embarrassing|don.t look at me)\b/i.test(cue.text)?'awkward':null;
 if(theme)return {theme,after:cue.start};
}
async function enrich(c,history,signal){
 const ref=intent(c);
 if(!ref||c.layout!=='blur'||c.hideCutaway||process.env.CLIPVERSE_OFFLINE==='1')return c;
 const cue=c.captions.find(l=>Math.abs(l.start-ref.after)<.35);if(!cue)return c;
 const at=cue.words?.at(-1)?.end??cue.end;
 if(at-c.start<1||c.end-at<1.6)return c;
 let item;
 try{item=await require('./reaction-search').search(ref.theme,signal,history.map(x=>x.cutaway?.id).filter(Boolean))}
 catch{signal.throwIfAborted()}
 if(!item)return c;
 c.cutaway={...item,after:cue.start};
 c.warnings??=[];
 c.warnings.push('Extern fragment van Tenor. Controleer het gebruik voor publicatie. '+item.page);
 return c;
}
module.exports={discover,intent,enrich};
