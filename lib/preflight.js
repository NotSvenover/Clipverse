'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const {montageCaptions,speechGap,missingSpeech}=require('./short-captions');
const {privacyRisk,privacyRisks,savedRisk}=require('./privacy-cues');
const {missingContext}=require('./omitted-context');
const platforms=['tiktok','youtube','instagram'];
// These fields describe a single YouTube review. A source credit, an AI
// declaration and a Studio claim each answer a different question.
const youtubeReview={
 materials:{footage:'Beeld',sound:'Stemmen en geluidseffecten',music:'Muziek, ook uit de bron'},
 rights:{unknown:'Nog onbekend',own:'Eigen werk',licensed:'Toestemming of licentie',missing:'Toestemming ontbreekt',absent:'Niet in deze export'},
 claims:{unknown:'Nog niet bekeken',checking:'Controle loopt',none:'Geen claim gemeld',unresolved:'Claim · gevolg onbekend',
  noVisibilityImpact:'Claim · blijft zichtbaar',regional:'Deels geblokkeerd',blocked:'Wereldwijd geblokkeerd'}
};
function youtubeAnswers(value,result,shorts){
 const {youtubeRights:rights,youtubeClaim:claim}=value;
 // Legacy free-text answers keep their original shape. New choices are
 // accepted only on their own question, even for an identical MP4.
 if(rights!==undefined){
  ensure(shorts&&value.id==='rights'&&rights&&typeof rights==='object'&&!Array.isArray(rights)&&
   Object.keys(rights).every(key=>Object.hasOwn(youtubeReview.materials,key)),'Controleer de rechten voor YouTube.',400);
  result.youtubeRights={};
  for(const key of Object.keys(youtubeReview.materials)){
   const choice=rights[key]===undefined?'unknown':rights[key];
   ensure(typeof choice==='string'&&Object.hasOwn(youtubeReview.rights,choice)&&!(key==='footage'&&choice==='absent'),
    'Onbekende keuze bij de rechten voor YouTube.',400);
   ensure(value.state!=='checked'||choice!=='unknown','Vul de rechten voor YouTube aan of laat de beoordeling op Onbekend staan.',400);
   result.youtubeRights[key]=choice;
  }
 }
 if(claim!==undefined){
  ensure(shorts&&value.id==='shorts'&&typeof claim==='string'&&Object.hasOwn(youtubeReview.claims,claim),
   'Controleer de claimstatus voor YouTube.',400);
  ensure(value.state!=='checked'||claim!=='unknown','Neem de melding uit YouTube Studio over of laat de beoordeling op Onbekend staan.',400);
  result.youtubeClaim=claim;
 }
}
// Answers describe the reviewed MP4 and the editor's decision for ONE destination.
// They are never defaults for publishing or a claim that a platform applied a label.
const disclosureHelp={
 tiktok:'Controleer de melding voor realistische AI-beelden, stemmen en ander geluid. Beoordeel achtergrondmuziek apart in TikTok. Een gewone ondertitel zegt hier niets over.',
 youtube:'YouTube noemt AI-muziek als voorbeeld. Controleer ook of realistische beelden of stemmen zijn gemaakt of veranderd. Kijk bij deze upload wat YouTube precies vraagt.',
 instagram:'Instagram noemt een met AI gemaakt muzieknummer als voorbeeld. Controleer ook realistisch beeld en geluid en lees de melding bij deze Reel.'
};
function disclosure(item){
 const input=item.disclosure??{};
 ensure(input&&typeof input==='object'&&!Array.isArray(input),'Controleer de drie keuzes bij het AI-label.',400);
 const saved={};
 for(const k of ['music','media','label']){
  const choice=input[k]===undefined?'unknown':input[k];
  ensure(['yes','no','unknown'].includes(choice),'Onbekende keuze bij het AI-label.',400);
  saved[k]=choice;
 }
 ensure(item.state!=='checked'||!Object.values(saved).includes('unknown'),'Vul eerst de drie keuzes in of laat de controle op Onbekend staan.',400);
 return saved;
}
const eligibility=require('./eligibility');
const tiktok=require('./tiktok-review');
const digest=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const changed='De export, tekst of beoordeling is gewijzigd. Open de controle opnieuw.';
function ensure(ok,message=changed,status=409){
 if(!ok)throw Object.assign(Error(message),{status,publicMessage:message});
}
function questions(platform,duration,privacyReview=false){
 const checks=[
  ['rights','Bron en toestemming','Vermeld wie beeld, stemmen, muziek en extra materiaal mag gebruiken, voor welk platform en waar het bewijs staat.'],
  ['contribution','Eigen bijdrage','Wat begrijpt of beleeft de kijker dankzij jouw montage of commentaar dat in de bron en eerdere versies ontbrak? Beschrijf het verschil naast opmaak en ondertitels.'],
  ['overlay','Logo’s en beeldkwaliteit','Bekijk ook transparante logo’s, QR-codes, stilstand, zwarte vlakken en onscherpte. Verifieer de herkomst of kies een toegestane bron.'],
  ['opening','Eerste drie seconden','Is de situatie meteen duidelijk, ook zonder geluid? Laat titel en eerste beeld dezelfde verwachting wekken.'],
  ['audio','Geluid en synchronisatie','Luister met geluid naar de hele export. Controleer verstaanbaarheid, muziek, pieken en de laatste woorden.'],
  ['disclosure','AI-muziek en label',disclosureHelp[platform]],
  ['captions','Tekst en uitsnede','Controleer de posttekst, titel, gezichten, emoji en ondertitels op een telefoon. Let op dubbele tekst, timing en bedekking door knoppen.'],
  ['context','Gevoelige context','Let op privacy, minderjarigen, kwetsende of gevaarlijke scènes en misleidende knips. Herstel ontbrekende context.'],
  ['ending','Verhaal en einde','Controleer de knips, ontknoping en volledige reactie. Waar zit het moment dat je zou doorsturen?']
 ];
 if(platform==='tiktok')checks.push(['feed','TikTok · Voor jou','Vergelijk eerdere meldingen over hergebruik, lage kwaliteit en QR-codes. Leg uit wat deze versie zelfstandig toevoegt.']);
 else if(platform==='instagram')checks.push(['reels','Reel en omslag','Bekijk je cover, de volledige Reel en de uitsnede op je profiel. Controleer apart of de muziek op Instagram mag worden gebruikt.']);
 else checks.push(['shorts','Shorts · formaat en claims',(duration>60?'Langer dan één minuut. Een actieve Content ID-claim blokkeert zo’n Short wereldwijd. ':'')+'Controleer formaat, licenties en bekende claims. Hergebruik voor inkomsten en aanbevelingen zijn aparte vragen.']);
 return checks.map(([id,label,hint])=>id==='context'&&privacyReview?
  {id,label,hint:hint+' Controleer de privacymelding en beschrijf de uitkomst zonder codes of privégegevens over te nemen.',privacyReview:true}:
  {id,label,hint});
}
function answers(input,checks,duration,previous=[]){
 ensure(Array.isArray(input)&&input.length<=checks.length,'Ongeldige beoordeling.',400);
 const shorts=checks.some(q=>q.id==='shorts');
 const seen=new Set();
 return input.map(value=>{
  const {id,state,note,start,end}=value||{};
  ensure(checks.some(q=>q.id===id)&&!seen.has(id)&&['unknown','checked','concern'].includes(state)&&
   typeof note==='string'&&note.length<=1200,'Controleer je invoer.',400);
  seen.add(id);
  ensure(start===null&&end===null||Number.isFinite(start)&&Number.isFinite(end)&&start>=0&&start<=end&&end<=duration,'Kies tijden binnen de export, in seconden.',400);
  ensure(state!=='concern'||note.trim()&&start!==null,'Geef bij een probleem het tijdvak en een voorstel voor herstel.',400);
  ensure(state!=='checked'||!['rights','contribution'].includes(id)||note.trim(),'Beschrijf de toestemming en eigen bijdrage bij de bijbehorende controles.',400);
  ensure(state!=='checked'||!checks.some(q=>q.id===id&&q.privacyReview)||note.trim(),
   'Beschrijf de handmatige privacycontrole zonder privégegevens over te nemen.',400);
  const result={id,state,note:note.trim(),start,end};
  if(value.basis!==undefined){
   ensure(id==='contribution'&&checks.some(q=>q.id==='feed')&&typeof value.basis==='string'&&Object.hasOwn(tiktok.choices,value.basis),
    'Onbekende keuze bij Eigen bijdrage voor TikTok.',400);
   result.basis=value.basis;
  }
  if(value.platformCheck!==undefined){
   ensure(id==='feed'&&typeof value.platformCheck==='string'&&Object.hasOwn(tiktok.platformChecks,value.platformCheck),
    'Onbekende keuze bij de TikTok-controle.',400);
   result.platformCheck=value.platformCheck;
  }
  youtubeAnswers(value,result,shorts);
  if(id==='disclosure')result.disclosure=disclosure(value);
  if(id==='contribution'&&shorts){
   // A previous free-text review can survive an unrelated edit on this
   // exact export. Never guess its category from the text or the footage.
   const prior=previous.find(item=>item.id===id);
   if(value.originality===undefined&&prior?.originality===undefined&&prior?.state==='checked'&&state===prior.state&&
     result.note===prior.note&&start===prior.start&&end===prior.end)return result;
   const choice=value.originality===undefined?'unknown':value.originality;
   ensure(typeof choice==='string'&&Object.hasOwn(eligibility.shortsOriginality,choice),'Onbekende keuze bij Eigen bijdrage.',400);
   ensure(state!=='checked'||choice!=='unknown','Kies wat je aan de Short toevoegt of laat de beoordeling op Onbekend staan.',400);
   result.originality=choice;
  }else ensure(value.originality===undefined,'Deze keuze hoort alleen bij Eigen bijdrage voor YouTube Shorts.',400);
  return result;
 });
}
// Older publication drafts could hold both account choices and YouTube
// metadata. Only the text for this destination belongs in a fallback review.
function publicationDraft(d,platform){
 if(!d)return d;
 const targeted=Object.hasOwn(d,'youtube')||Object.hasOwn(d,'tiktok');
 if(targeted&&!d[platform])return undefined;
 if(platform==='youtube'){
  if(!Object.hasOwn(d,'tiktok'))return d;
  const {tiktok,...other}=d;
  return other;
 }
 const fields=targeted?['tiktok','hook','caption','hashtags']:['title','hook','caption','description','hashtags'];
 const scoped=Object.fromEntries(Object.entries(d).filter(([key])=>fields.includes(key)));
 return Object.keys(scoped).length?scoped:undefined;
}
const draftText=d=>d?[d.title,d.hook,d.caption,d.description,d.hashtags].filter(Boolean).join('\n'):'';
// A cut can retain only the digits of a longer spoken statement. Project
// source evidence onto retained seconds as well as reading the final captions.
function privateRanges(c,segments,speed,info,montage,transcript){
 const result=[],seen=new Set();
 function include(r,start,end){
  start=Math.min(info.duration,Math.max(0,start/speed));
  end=Math.min(info.duration,Math.max(0,end/speed));
  const key=[r.kind,start,end].join('/');
  if(end>start&&!seen.has(key)){seen.add(key);result.push({start,end,message:r.message});}
 }
 for(const r of privacyRisks(montage))include(r,r.start,r.end);
 const original=privacyRisks(c.captions);
 if(info.audio&&transcript?.length)original.push(...privacyRisks(transcript));
 const saved=savedRisk(c.privacyReview);
 if(saved&&saved.start!==null)original.push(saved);
 let offset=0;
 for(const part of segments){
  for(const r of original){
   if(r.start>=part.end||r.end<=part.start)continue;
   include(r,offset+Math.max(0,r.start-part.start),offset+Math.min(part.end,r.end)-part.start);
  }
  offset+=part.end-part.start;
 }
 return result;
}
const withheld='Tekst afgeschermd voor privacycontrole.';
const cutNotice='Montageknip. Controleer de overgang en de betekenis van de zin.';
// A local archive piece usually starts before its scan window. Map from
// the actual media origin, never from a filename or the scan start.
function twitchCuts(source,timeline,get){
 const r=source?.radar;
 if(!r||timeline.privacyReview||source.watermarkParent||source.callback||source.retained||
    typeof r.vod!=='string'||!require('./archive').idPattern.test(r.vod))return;
 const {key,kind}=require('./archive-service');
 const record=get(key(r.vod),kind);
 if(record?.vod!==r.vod||!Array.isArray(record.entries))return;
 const ref=record.entries.find(e=>e?.sourceId===source.id);
 if(!ref||!require('./archive-coverage').matches(source,ref,r.vod))return;
 if(!timeline.segments?.length||timeline.segments.some(s=>!require('./archive').valid(s)||
     s.start<0||s.end+r.origin>r.mediaEnd+.001))return;
 return {vod:r.vod,ranges:timeline.segments.map(s=>({start:r.origin+s.start,end:r.origin+s.end}))};
}
// Only fold duplicate privacy prompts if the other playback range covers
// the entire finding. The signed report and all historical timecodes survive.
function reviewNavigation(findings){
 const cutMarkers=[],coveredMarkers=[],endByText=new Map();
 const privateTimes=[];
 findings.forEach((f,i)=>{
  if(f.check==='ending'&&f.text===cutNotice&&Number.isFinite(f.start)&&f.start===f.end)cutMarkers.push(i);
  if(f.check==='context'&&Number.isFinite(f.start)&&Number.isFinite(f.end)&&f.end>f.start)privateTimes.push(i);
 });
 privateTimes.sort((a,b)=>findings[a].start-findings[b].start||findings[b].end-findings[a].end);
 for(const i of privateTimes){
  const {text,end}=findings[i];
  if(endByText.get(text)>=end)coveredMarkers.push(i);
  else endByText.set(text,end);
 }
 return {cutMarkers,coveredMarkers};
}
function inspectTimeline(c,info,warnings,transcript){
 const segments=c.export.sourceSegments||c.segments||[{start:c.start,end:c.end}];
 const speed=c.export.speed||c.speed||1;
 const montage=montageCaptions({segments,captions:c.captions||[]});
 const ranges=privateRanges(c,segments,speed,info,montage,transcript);
 const heading=privacyRisk([{text:c.title},{text:c.hook}]);
 const unlocated=savedRisk(c.privacyReview)?.start===null;
 const privacyReview=!!(ranges.length||heading||unlocated);
 const cues=montage.map(({start,end,text})=>({start:start/speed,end:end/speed,
  text:unlocated||ranges.some(r=>r.start<end/speed&&r.end>start/speed)?withheld:text}));
 const findings=[];
 function add(check,text,start=null,end=start){
  findings.push({check,text,start,end});
 }
 // New exports include typed MP4 positions. Do not parse rounded Dutch
 // timestamps back out of display strings or attach them to a new edit.
 const review=c.export.inspection;
 const typed=review?.revision===c.revision&&c.export.revision===c.revision&&Array.isArray(review?.issues)?review:null;
 if(typed)for(const issue of typed.issues){
  if(typeof issue?.message!=='string')continue;
  const check=({audio:'audio',video:'overlay',cuts:'ending',subtitles:'captions'})[issue.area];
  const at=Number.isFinite(issue.at)&&issue.at>=0&&issue.at<info.duration?issue.at:null;
  if(typeof check==='string')add(check,issue.message,at);
 }
 for(const text of new Set([...(c.export.warnings||[]),...warnings])){
  if(typeof text!=='string')continue;
  if(typed?.warnings?.includes(text))continue;
  const check=/watermerk|zwart|stilstaand|tussenbeeld/i.test(text)?'overlay':/audio|stilte/i.test(text)?'audio':/transcript|spraak/i.test(text)?'ending':'captions';
  const times=check==='overlay'||/tekstlaag/i.test(text)?[...text.matchAll(/(\d+(?:\.\d+)?)\s*s\b/g)].map(m=>Number(m[1])).filter(n=>n<info.duration):[];
  for(const time of times.length?times:[null])add(check,text,time);
 }
 if(!info.audio)add('audio','Geen audiostream. Controleer of dit de bedoeling is.');
 if(!privacyReview&&!c.sensitive&&info.audio){
  for(const cut of missingContext(segments,transcript,speed,info.duration)){
   add('ending','Bij de knip op '+Number(cut.toFixed(2)).toString().replace('.',',')+' s valt mogelijk uitleg weg. Is duidelijk waarom de spreker zo reageert?',Math.max(0,cut-2),Math.min(info.duration,cut+2));
  }
 }
 for(const range of ranges)add('context',range.message,range.start,range.end);
 if(heading)add('context','Titel of beeldtekst. '+heading.message);
 if(!ranges.length&&!heading){
  if(unlocated)add('context','Controleer de bron handmatig op privégegevens in beeld, geluid en ondertitels.');
  else if(c.sensitive)add('context','Deze clip is gemarkeerd voor inhoudelijke controle.');
 }
 if(c.remake?.source)add('rights','Origineel · '+(c.remake.source.credit||'bronvermelding onbekend')+'. De vastgelegde toestemming geldt voor lokale montage. Controleer publicatierechten per platform apart.');
 for(const layer of c.layers||[]){
  if(!['insert','sound'].includes(layer.kind)||layer.enabled===false||layer.at>=info.duration||layer.duration<=0)continue;
  // Muted inserts still contribute a picture. Muted audio-only layers never reach the muxer.
  if(layer.kind==='sound'&&(layer.mute||layer.volume===0||info.audio===false))continue;
  const credit=layer.cleared===true&&layer.credit?.trim();
  const name=layer.kind==='insert'?'Ingevoegd beeld':'Extra geluid';
  add('rights',name+' · '+(credit?'Bron volgens montage: '+credit+'. Controleer het bewijs en bereik van de toestemming.':'Toestemming of bronvermelding ontbreekt. Controleer het materiaal.'),layer.at,Math.min(info.duration,layer.at+layer.duration));
 }
 if(c.uncertainCamera)add('captions','Uitsnede onzeker. Controleer beide beeldranden.');
 if(c.uncertainSpeech)add('audio','Spraakherkenning onzeker. Vergelijk met de gesproken woorden.');
 const possibleGaps=c.hideCaptions||!info.audio?[]:(c.captions||[]).map((_,i)=>speechGap(c.captions,i,segments)).filter(Boolean);
 if(!c.hideCaptions&&info.audio)possibleGaps.push(...missingSpeech(c.captions,c.narrative?.gaps,segments,c.checkedSpeech,possibleGaps));
 let offset=0;
 for(const part of segments){
  for(const gap of possibleGaps){
   if(gap.start<part.start||gap.end>part.end+.001)continue;
   add('captions','Hier hoor je mogelijk meer dan er staat. Luister dit stukje terug in de editor.',
    offset+(gap.start-part.start)/speed,offset+(Math.min(gap.end,part.end)-part.start)/speed);
  }
  if(offset)add('ending',cutNotice,offset);
  offset+=(part.end-part.start)/speed;
 }
 if(Math.abs(info.duration-offset)>.3)add('ending','Duur wijkt af van de montage. Controleer de laatste seconden en maak waar nodig een nieuwe export.');
 if(!c.hideCaptions)for(let i=1;i<cues.length;i++){
  const prev=cues[i-1],cue=cues[i];
  if(cue.start<prev.end-.05)add('captions','Overlappende tekst in het transcript. Controleer het beeld.',cue.start,Math.min(prev.end,cue.end));
 }
 return {findings,segments,cues,...(privacyReview?{privacyReview:true}:{})};
}
function comparisons(posts,c,source,platform){
 const creator=String(source?.creator||c.creator||'').trim().toLowerCase();
 return posts.filter(p=>p.platform===platform).flatMap(p=>{
  const latest=p.snapshots.at(-1);
  const restriction=p.snapshots.findLast(eligibility.hasNotice);
  const match=p.clipId===c.id?'Dezelfde clip':p.sourceId&&p.sourceId===c.sourceId?'Dezelfde bron':
   creator&&creator===String(p.creator||'').trim().toLowerCase()?'Dezelfde maker':
   restriction?.scope==='account'?'Accountmelding':restriction?'Andere post met melding':null;
  if(!match)return [];
  const notice=restriction?.notice||'';
  const checks=[];
  if(eligibility.grouped.test(notice))checks.push('contribution','overlay');
  if(/copyright|rechten|intellectual property|content id/i.test(notice))checks.push('rights');
  if(/\bage\b|leeftijd|veilig|danger|sensitive/i.test(notice))checks.push('context');
  return [{match,video:p.video,title:p.title,creator:p.creator,revision:p.revision,at:latest?.at,eligibility:latest?.eligibility||'unknown',
   restriction:restriction?{notice,scope:restriction.scope,observed:restriction.firstObserved||restriction.at,reference:restriction.reference,
    appeal:p.snapshots.findLast(s=>s.at>=restriction.at&&s.appeal&&s.appeal!=='unknown')?.appeal||'unknown',checks}:null}];
 });
}
function story(c,timeline){
 if(timeline.privacyReview)return {sourceId:c.sourceId,segments:timeline.segments,dialogue:'',title:'',addition:null};
 return {sourceId:c.sourceId,segments:timeline.segments,dialogue:timeline.cues.map(q=>q.text).join(' ').slice(0,12000),
  title:c.hook||c.title,addition:c.remake?.contribution||c.editorial?.text||null};
}
function privateRecord(row){
 return privacyRisk([row.story?.dialogue,row.story?.title,row.hook,row.draft].filter(Boolean).map(text=>({text})));
}
// Editorial triage only. Compare the body of the dialogue, not a shared opener,
// typography, topic, title or creator. Use the longer cut as the denominator.
function phrases(dialogue){
 const words=dialogue.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
 return new Set(words.slice(0,-2).map((w,i)=>w+' '+words[i+1]+' '+words[i+2]));
}
// A slow motion replay is not new footage. Union repeated ranges on each
// source clock before counting shared seconds across two different edits.
function distinctRanges(segments){
 const ranges=[];
 const ordered=segments.filter(s=>Number.isFinite(s.start)&&Number.isFinite(s.end)&&s.end>s.start).sort((a,b)=>a.start-b.start);
 for(const {start,end} of ordered){
  const last=ranges.at(-1);
  if(last&&start<=last.end)last.end=Math.max(last.end,end);
  else ranges.push({start,end});
 }
 return ranges;
}
function overlap(a,b){
 const intervals=[];
 const length=parts=>parts.reduce((sum,s)=>sum+s.end-s.start,0);
 const same=!!a.sourceId&&a.sourceId===b.sourceId;
 const first=same?distinctRanges(a.segments):[],second=same?distinctRanges(b.segments):[];
 if(same)for(const x of first)for(const y of second){
  const start=Math.max(x.start,y.start),end=Math.min(x.end,y.end);
  if(end>start)intervals.push({start,end});
 }
 const seconds=length(intervals);
 const fraction=same?seconds/Math.max(.001,length(first),length(second)):null;
 const left=phrases(a.dialogue),right=phrases(b.dialogue);
 const shared=[...left].filter(phrase=>right.has(phrase));
 const spoken=left.size&&right.size?shared.length/Math.max(left.size,right.size):null;
 // If the only match is an identical leading passage, two different endings
 // may simply follow a recurring introduction.
 let repeated=false;
 if(spoken>=.65&&shared.length>=6){
  const x=[...left],y=[...right];
  let prefix=0;
  while(prefix<Math.min(x.length,y.length)&&x[prefix]===y[prefix])prefix++;
  repeated=prefix===Math.max(x.length,y.length)||shared.length-prefix>=2;
 }
 const sameTitle=!!a.title?.trim()&&!!b.title?.trim()&&a.title.trim().toLowerCase()===b.title.trim().toLowerCase();
 // A short story can be nested in a much longer cut. Keep that independent
 // of whole-story resemblance. Require one continuous stretch and speech
 // evidence. A recurring opener followed by two different stories is weak.
 const shorter=same?Math.min(length(first),length(second)):0;
 const contained=shorter?Math.min(1,seconds/shorter):0;
 const longest=intervals.reduce((n,x)=>Math.max(n,x.end-x.start),0);
 const introOnly=intervals.length===1&&intervals[0].start===first[0].start&&intervals[0].start===second[0].start&&
  shorter-seconds>1;
 const corroborated=shared.length>=3&&!/^(?:welcome (?:back |to )?|hey everyone |hey guys |hello everyone |thanks for watching |like and subscribe )/.test(shared[0]+' ');
 const excerpt=!introOnly&&fraction<.65&&corroborated&&(
  contained>=.9&&(longest>=8||longest>=3&&sameTitle)||
  contained>=.6&&longest>=10&&shared.length>=6);
 const match=(fraction>=.65&&seconds>=3)||repeated||excerpt;
 return {match,seconds:same?seconds:null,intervals,spoken,example:shared[0]||null,
  sameTitle,...(excerpt?{excerpt:contained}:{}),
  additionDiffers:a.addition&&b.addition?a.addition!==b.addition:null};
}
// An older statistics row identifies a post, not the exact bytes that were
// uploaded. Keep suggestions outside the version-bound history and learning.
// Require one unambiguous project, a matching publication minute and a
// successful count. Never reconstruct a missing stamp or disclose its text.
function archiveReview(posts,platform,current,observations,get){
 const candidates=posts.filter(p=>p.platform===platform&&!p.clipId&&!p.stamp&&p.withoutExport===true&&
  p.video&&Number.isFinite(Date.parse(p.publishedAt))&&p.snapshots.at(-1)?.visibility==='public');
 if(!candidates.length)return;
 const byVideo=new Map();
 for(const r of observations){
  if(r.platform!==platform||!r.video)continue;
  if(!byVideo.has(r.video))byVideo.set(r.video,[]);
  byVideo.get(r.video).push(r);
 }
 const possible=[];
 let inspected=0;
 for(const p of candidates){
  const records=byVideo.get(p.video)||[];
  const minute=Math.floor(Date.parse(p.publishedAt)/60000);
  const hits=records.filter(r=>!r.error&&Number.isFinite(r.published)&&Number.isSafeInteger(r.views)&&r.views>=0);
  const id=hits[0]?.clip;
  if(!id||records.some(r=>r.clip!==id)||hits.some(r=>Math.floor(r.published/60000)!==minute))continue;
  const clip=get(id,'clip');
  if(!clip||clip.trashedAt||clip.sensitive||clip.privacyReview||!clip.export||
     clip.revision!==clip.export.revision||!clip.export.sourceSegments?.length)continue;
  const duration=clip.export.media?.duration;
  if(!Number.isFinite(duration)||duration<=0)continue;
  const timeline=inspectTimeline(clip,{duration,audio:true},[],get(clip.sourceId,'source')?.transcript);
  if(timeline.privacyReview)continue;
  const ev=overlap(current,story(clip,timeline));
  if(ev.spoken===null&&ev.seconds===null)continue;
  inspected++;
  if(ev.match)possible.push({video:p.video,publishedAt:p.publishedAt,seconds:ev.seconds,spoken:ev.spoken});
 }
 possible.sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt));
 return {total:candidates.length,inspected,possible};
}
function channelReview(posts,platform,current,lookup){
 const rows=[];
 for(const p of posts){
  if(p.platform!==platform||!p.clipId||!p.video||!Number.isFinite(Date.parse(p.publishedAt)))continue;
  const observed=p.snapshots.filter(s=>s.visibility==='public');
  if(!observed.length)continue;
  const lifetime=observed.filter(s=>!s.period||s.period==='lifetime');
  const views=p.inconsistent?null:lifetime.findLast(s=>Number.isFinite(s.views));
  const watch=lifetime.findLast(s=>Number.isFinite(s.watch));
  const other=lookup(p);
  rows.push({video:p.video,publishedAt:p.publishedAt,title:p.title||other?.title,addition:other?.addition,
   views:views?.views??null,viewsAt:views?.at,watch:watch?.watch??null,watchAt:watch?.at,
   evidence:other?overlap(current,other):null});
 }
 rows.sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt));
 const top=k=>rows.filter(r=>r[k]!==null).sort((a,b)=>b[k]-a[k]).slice(0,3).map(r=>r.video);
 const groups={recent:rows.slice(0,3).map(r=>r.video),views:top('views'),watch:top('watch'),
  similar:rows.filter(r=>r.evidence?.match).map(r=>r.video)};
 const selected=new Set(Object.values(groups).flat());
 return {total:rows.length,compared:rows.filter(r=>r.evidence&&(r.evidence.seconds!==null||r.evidence.spoken!==null)).length,groups,
  rows:rows.filter(r=>selected.has(r.video)),title:current.title,addition:current.addition};
}
// Bind byte-range playback to the observed artifact without rehashing the MP4
// for every seek. Saving a preflight always reads and hashes the entire file.
function playbackStamp(c,stat){
 return digest([c.id,c.revision,c.export.artifact||'',c.export.file,stat.ino,stat.dev,stat.size,stat.ctimeMs,stat.mtimeMs]);
}
function matchesPlayback(c,stat,review){
 return stat?.isFile()&&typeof review==='string'&&review===playbackStamp(c,stat);
}
async function hashFile(file,stat){
 const handle=await fs.open(file,'r');
 try{
  const hash=crypto.createHash('sha256');
  const buffer=Buffer.alloc(Math.min(stat.size,1024*1024));
  for(let offset=0;offset<stat.size;){
   const {bytesRead}=await handle.read(buffer,0,Math.min(buffer.length,stat.size-offset),offset);
   ensure(bytesRead);
   hash.update(buffer.subarray(0,bytesRead));
   offset+=bytesRead;
  }
  return hash.digest('hex');
 }finally{await handle.close()}
}
function register(app,{get,save,all,DATA,media,overlay=require('./overlay-scan'),evidence=require('./evidence')}){
 const cache=new Map();
 let busy=false;
 function clip(id){
  const c=get(id,'clip');
  ensure(c&&!c.trashedAt,'Clip niet gevonden.',404);
  ensure(c.export?.file&&c.export.revision===c.revision&&/^[\w.-]+\.mp4$/i.test(c.export.file),'Maak eerst een actuele MP4-export.');
  return c;
 }
 async function review(req,res,write){
  res.set('Cache-Control','no-store');
  if(write&&!req.is('application/json'))return res.sendStatus(415);
  if(busy)return res.status(409).json({error:'Een andere export wordt gecontroleerd. Probeer het zo opnieuw.'});
  busy=true;
  try{
   const c=clip(req.params.id),file=path.join(DATA,'exports',c.export.file);
   const stat=await fs.lstat(file).catch(()=>null);
   ensure(stat?.isFile()&&stat.size,'Het exportbestand ontbreekt. Exporteer opnieuw.');
   const hash=await hashFile(file,stat);
   let scan=cache.get(hash);
   if(!scan){
    const signal=AbortSignal.timeout(60000);
    const info=await media.probe(file,signal);
    ensure(info.duration>0&&Number.isFinite(info.duration),'De duur van deze export is onbekend.');
    // Keep neutral playback measurements out of the review key.
    // New warnings still invalidate old answers via timeline.findings.
    let sound;
    const warnings=await overlay.inspect(file,info.duration,signal,info.audio?result=>{sound=result}:null);
    if(sound!==undefined)warnings.push(...require('./export-audio').cautions(sound));
    scan={info,warnings,sound};
    if(cache.size>=20)cache.delete(cache.keys().next().value);
   }
   const after=await fs.lstat(file);
   ensure(stat.size===after.size&&stat.ctimeMs===after.ctimeMs&&stat.mtimeMs===after.mtimeMs&&stat.ino===after.ino&&
    digest(c.export)===digest(clip(c.id).export));
   if(!scan.warnings.some(w=>w.includes('mislukt')))cache.set(hash,scan);
   const {info,warnings}=scan;
   const source=get(c.sourceId,'source');
   const origin={id:c.sourceId,name:source?.name,creator:source?.creator||c.creator,platform:source?.originPlatform||source?.platform,
    url:source?.attributionUrl||source?.originalUrl,derived:!!source?.watermarkParent};
   const timeline=inspectTimeline(c,info,warnings,source?.transcript);
   const publicationIssue=require('./publication-quality').publicationIssue(c,get,info);
   if(publicationIssue)timeline.findings.push({check:'overlay',text:publicationIssue,start:null,end:null});
   const hook=timeline.privacyReview?'':c.hook;
   const posts=evidence.posts(all);
   const archive=posts.some(p=>p.withoutExport)?all('post5'):[];
   const records=all('preflight').reverse().sort((a,b)=>b.created.localeCompare(a.created));
   const previous=records.filter(r=>r.clipId===c.id);
   const currentStory=story(c,timeline);
   const stamp=evidence.stamp(c,DATA);
   function lookup(post){
    if(!post.stamp)return null;
    const saved=records.find(r=>r.clipId===post.clipId&&r.platform===post.platform&&r.revision===post.revision&&r.stamp===post.stamp);
    if(saved?.story){
     if(privateRecord(saved))return {...saved.story,dialogue:'',title:'',addition:null};
     return {...saved.story,addition:saved.items.find(i=>i.id==='contribution'&&i.state==='checked')?.note||saved.story.addition};
    }
    const other=get(post.clipId,'clip');
    if(!other?.export||other.revision!==post.revision||other.export.revision!==post.revision||evidence.stamp(other,DATA)!==post.stamp)return null;
    return story(other,inspectTimeline(other,{duration:post.seconds,audio:true},[]));
   }
   const submissions=all('submission').filter(j=>j.clip===c.id||j.hash===hash);
   const reports={};
   for(const platform of platforms){
    // Reels is local review only. Never infer its text or disclosure from either Studio.
    const plan=platform==='instagram'?null:get('plan-'+c.id+'-'+platform,'planDraft');
    const shared=platform==='instagram'||plan?.d?null:get('publication-'+c.id,'publicationDraft')?.d;
    const d=platform==='instagram'?null:plan?.d||publicationDraft(shared,platform);
    const text=draftText(d);
    const draftRisk=privacyRisk([{text}]);
    const protect=!!(timeline.privacyReview||draftRisk);
    const draft=protect&&text?withheld:text;
    const checks=questions(platform,info.duration,protect);
    const related=comparisons(posts,c,source,platform);
    const channel=channelReview(posts.filter(p=>!stamp||p.clipId!==c.id||p.stamp!==stamp),platform,currentStory,lookup);
    if(!protect&&!c.sensitive){
     const historical=archiveReview(posts,platform,currentStory,archive,get);
     if(historical)channel.archive=historical;
    }
    const history=previous.filter(r=>r.platform===platform).map(r=>protect||privateRecord(r)?
     {...r,draft:'',hook:'',story:undefined,channel:undefined}:r);
    const attempts=submissions.filter(j=>j.platform===platform).map(j=>({exact:j.hash===hash,created:j.created,status:j.status}));
    const alerts=[];
    if(channel.archive?.possible.length)alerts.push('Mogelijk eerder gebruikt. Bekijk de oude montages bij Kanaal vergelijken. De geplaatste versie is onbekend.');
    if(draftRisk)alerts.push('Opgeslagen posttekst. '+draftRisk.message);
    if(platform==='youtube'&&(info.duration>180||info.width*(info.sar||1)>info.height))alerts.push('Buiten het standaard Shorts-formaat. Controleer op vierkant of verticaal beeld van maximaal drie minuten.');
    if(platform==='instagram')alerts.push('Alleen een lokale controle. Controleer je tekst en instellingen in Instagram.');
    else if(!draft)alerts.push('De posttekst is onbekend. Controleer die apart.');
    const plannedLabel=platform==='youtube'&&plan?.key===digest([c.id,c.revision,c.export.file,hash])&&['yes','no'].includes(plan.d?.synthetic)?plan.d.synthetic:null;
    if(plan&&plan.key!==digest([c.id,c.revision,c.export.file,hash]))alerts.push('Dit tekstconcept hoort mogelijk bij een andere export.');
    if(!source)alerts.push('Het bronrecord ontbreekt. Leg de herkomst vast.');
    if(attempts.some(j=>j.exact))alerts.push('Dit bestand staat al in de verzendgeschiedenis. Controleer de bestaande vermelding.');
    const contribution=platform==='tiktok'?eligibility.review(timeline.segments,related,origin):null;
    function reviewKey(copy){
     const inputs=[c.id,c.revision,hash,platform,origin,info,timeline,checks,related,attempts,copy,alerts,c.hook,c.hideCaptions,channel];
     if(timeline.privacyReview)inputs.push(c.title,c.captions);
     if(contribution)inputs.push(contribution);
     if(plannedLabel)inputs.push(plannedLabel);
     return digest(inputs);
    }
    const key=reviewKey(d);
    let current=history.find(h=>h.key===key)||null;
    if(!current&&shared&&d&&shared!==d&&text===draftText(shared)){
     // Reuse a pre-isolation note only if the original full key still matches
     // and this destination retained exactly the same displayed text.
     const legacyKey=reviewKey(shared);
     current=history.find(h=>h.key===legacyKey)||null;
    }
    reports[platform]={key,contribution,draft,plannedLabel,checks,related,channel,alerts,attempts,history,current};
    // Keep the existing review key. This supplements the contribution note
    // without invalidating the other answers on an unchanged MP4 and draft.
    if(platform==='tiktok'){
     reports[platform].tiktokReview={platformChecks:tiktok.platformChecks,choices:tiktok.choices,suggestion:tiktok.suggestion(c,protect),
      message:tiktok.verdict(current),binding:tiktok.binding(c,source,related,text),protect};
    }
    if(platform==='youtube'){
     reports[platform].originality=eligibility.shortsOriginality;
     reports[platform].youtubeReview=youtubeReview;
    }
   }
   if(write){
    const {platform,key,previousId,items}=req.body||{};
    ensure(platforms.includes(platform),'Onbekend platform.',400);
    const report=reports[platform];
    ensure(report.key===key&&(report.current?.id??null)===previousId);
    const row={id:'preflight-'+crypto.randomUUID(),created:new Date().toISOString(),clipId:c.id,revision:c.revision,platform,key,hash,
     origin,draft:report.draft,segments:timeline.segments,hook,findings:timeline.findings,alerts:report.alerts,
     stamp,story:currentStory,contribution:report.contribution,channel:report.channel,related:report.related,items:answers(items,report.checks,info.duration,report.current?.items)};
    if(platform==='tiktok'){
     row.tiktokBinding=report.tiktokReview.binding;
     row.privateReview=report.tiktokReview.protect;
     row.tiktokHold=tiktok.verdict(row);
    }
    save('preflight',row);
    return res.json(row);
   }
   // Routine cut markers are navigation. Keep their original records and review
   // keys unchanged, including other findings at exactly the same timestamp.
   res.json({id:c.id,publicationIssue,twitchCuts:twitchCuts(source,timeline,get),...reviewNavigation(timeline.findings),review:playbackStamp(c,stat),artifact:c.export.artifact||'',title:timeline.privacyReview?'Privacy controleren':c.title,hook,hidden:c.hideCaptions,revision:c.revision,origin,hash,info,sound:scan.sound??null,...timeline,reports});
  }catch(e){
   res.status(e.publicMessage?e.status:422).json({error:e.publicMessage||'Controle niet voltooid. Controleer of de MP4 afspeelt en probeer opnieuw.'});
  }finally{busy=false}
 }
 app.get('/api/preflight/:id',(req,res)=>review(req,res,false));
 app.post('/api/preflight/:id',(req,res)=>review(req,res,true));
}
function checkTikTok({all,get},c,hash,d,planned){
 const source=get(c.sourceId,'source');
 const related=comparisons(require('./evidence').posts(all),c,source,'tiktok');
 const text=draftText(planned?d:publicationDraft(d,'tiktok'));
 tiktok.requireReview(all('preflight'),c,hash,tiktok.binding(c,source,related,text));
}
module.exports={checkTikTok,register,matchesPlayback,questions,answers,inspectTimeline,comparisons,channelReview,archiveReview,reviewNavigation};
