const twitchSlate=require('./twitch-slate');

// A multi-scene edit can span a long gap in source time. An ad (or a
// second clip) inside that gap is not part of the edit. If a caller has
// switched clocks without translating the parts, fail conservatively.
function spans(clip){
 const {segments:p,start,end}=clip;
 if(!Array.isArray(p)||!p.length||!p.every(x=>x?.start>=start&&x.end<=end&&x.end>x.start)||
    !p.some(x=>x.start===start)||!p.some(x=>x.end===end))return [clip];
 return p;
}
function overlap(a,b){
 if(!(a.start<b.end&&a.end>b.start))return false;
 if(!a.segments?.length&&!b.segments?.length)return true;
 const right=spans(b);
 return spans(a).some(x=>right.some(y=>x.start<y.end&&x.end>y.start));
}
// Validate the cut list in its own clock, then translate only played
// intervals into block time. A re-edit may use both sides of the gap too.
function usedRanges(clips,offset=0){
 return clips.flatMap(spans).map(p=>[p.start-offset,p.end-offset]);
}
function alreadyUsed(clip,ranges){
 return ranges.length>0&&spans(clip).some(p=>ranges.some(([from,to])=>p.start<to&&p.end>from));
}
function markers(items=[]){
 if(!Array.isArray(items)||items.length>2000||items.some(x=>!Number.isFinite(x?.start)||!Number.isFinite(x.end)||x.start<0||x.end<=x.start))
  throw Error('Ongeldig reclame-interval in bronseconden.');
 return items.map(({start,end})=>({start,end,reason:'Gemarkeerd reclameblok',confirmed:true}));
}
function providerBreaks(raw){
 // Only explicit, timed chapters from the downloaded timeline.
 if(!Array.isArray(raw?.chapters))return [];
 return merge(raw.chapters.slice(0,2000).flatMap(ch=>{
  if(!/^(?:ad break|commercial break|advertisement|reclameblok|reclamepauze|sponsorsegment|sponsored segment)$/i.test(String(ch?.title).trim()))return [];
  const {start_time:start,end_time:end}=ch;
  return Number.isFinite(start)&&Number.isFinite(end)&&start>=0&&end>start?markers([{start,end}]):[];
 }));
}
function merge(items){
 const result=[];
 for(const x of items.slice().sort((a,b)=>a.start-b.start)){
  const prev=result.findLast(p=>p.reason===x.reason&&p.confirmed===x.confirmed);
  if(prev&&prev.end>=x.start)prev.end=Math.max(prev.end,x.end);
  else result.push({...x});
 }
 return result;
}
function detect({segments=[],levels=[],visuals=[],raw,duration,offset=0,platform}){
 const found=[];
 function add(start,end,reason,confirmed){
  if(start<Math.min(duration,end))found.push({start:start+offset,end:Math.min(duration,end)+offset,reason,confirmed});
 }
 const blank=[],still=[],quiet=[],slate=platform==='Twitch'&&raw?[]:null;
 for(let i=0;i<Math.max(visuals.length,levels.length,Math.floor((raw?.length||0)/2304));i++){
  const frame=raw?.subarray(i*2304,(i+1)*2304);
  if(slate&&i<duration)slate.push(twitchSlate.matches(frame));
  blank.push(!!frame?.length&&frame.every(p=>p<10)||!!frame?.length&&frame.every(p=>p>246));
  quiet.push(levels[i]<.0005);
  still.push(visuals[i]<.0015);
 }
 function runs(flags,min,reason,confirm){
  for(let i=0;i<flags.length;){
   const start=i++;
   if(!flags[start])continue;
   while(flags[i])i++;
   if(i-start>=min)add(start,i,reason,confirm(start,i));
  }
 }
 runs(blank,7,'Leeg beeld',(a,b)=>quiet.slice(a,b).every(Boolean)||!levels.length);
 runs(quiet,12,'Langdurige stilte',(a,b)=>blank.slice(a,b).every(Boolean));
 runs(still,20,'Mogelijk wachtbeeld',()=>false);
 if(slate)runs(slate,3,'Twitch-reclamepauze',()=>true);
 for(let i=0;i<segments.length;i++){
  const s=segments[i],next=segments[i+1];
  const pair=next&&next.start-s.end<2&&next.end-s.start<=18;
  const own=s.text.toLowerCase();
  const text=(own+(pair?' '+next.text.toLowerCase():'')).replace(/\s+/g,' ');
  const end=pair?next.end:s.end;
  const discussion=/\b(?:reacting to|reviewing|quoted?|reactie op|bespreek|zeiden|reclame waarin|advertisement says|that ad|that commercial|the commercial|de reclame|die advertentie|advert says|commercial says|reclame zegt|in een reclame|in an ad|about (?:the |an )?ad|over (?:de |die |een )?reclame|this ad|deze reclame|they said|he said|the ad says|in (?:the|that) ad|talking about|fake ad|not sponsored|geen sponsor|niet gesponsord|in (?:de|die) reclame|ze zeggen|hij zei|over reclame)\b/.test((segments[i-1]&&s.start-segments[i-1].end<2?segments[i-1].text.toLowerCase()+' ':'')+text);
  const pitch=/\b(?:sponsored by|brought to you by|gesponsord door|onze sponsor|our sponsor|dank aan (?:de|onze) sponsor)\b/.test(text);
  const code=/\b(?:use|enter|apply|gebruik|vul) (?:mijn |my |the |de |our |onze )?(?:promo ?code|code|kortingscode|discount code)\b/.test(text);
  const salePattern=/(?:%\s*(?:off|korting)|\b(?:korting|aanbieding|discount(?! code)|percent off|buy now|shop now|bestel nu|koop nu|link in (?:de |the |my )?(?:bio|description|beschrijving)|free trial|gratis proefperiode)\b)/;
  const sale=salePattern.test(text);
  if((pitch||code)&&!discussion && /\b(?:sponsored|gesponsord|brought|onze sponsor|our sponsor|gebruik|use|enter|apply|vul)\b/i.test(s.text)){
   const self=/\b(?:this (?:video|stream|episode)|deze (?:video|stream|aflevering)) (?:is |wordt )?(?:sponsored by|gesponsord door)\b/.test(text);
   const throughNext=pair&&!salePattern.test(own)&&(sale||!/sponsored by|gesponsord door|our sponsor|onze sponsor|brought to you by|code/i.test(own));
   add(s.start,throughNext?end:s.end,'Sponsorboodschap of verkoopcode',self||sale);
  }
  const hold=/\b(?:commercial break|ad break|reclamepauze|reclameblok|starting soon|be right back|stream (?:will start|starts) in|technical difficulties|signal lost|we zijn zo terug|even geduld|technische storing|verbinding verbroken|stream begint over|please stand by|tijdelijk offline|countdown|aftellen|5 4 3 2 1|five four three two one|vijf vier drie twee een)\b/i.test(s.text.replace(/[,!.]/g,''));
  if(hold){
   let a=Math.floor(s.start),b=Math.ceil(s.end);
   while(a>0&&still[a]&&s.start-a<30)a--;
   while(still[b]&&b-s.end<30)b++;
   const fixed=b-a>=7&&still.slice(a+1,b).every(Boolean)&&b<=still.length;
   add(fixed?a:s.start,fixed?b:s.end,'Aftellen, wachtbeeld of storing',fixed&&!discussion&&!/\b(?:countdown|aftellen|5 4|five four|vijf vier)\b/i.test(s.text));
  }
 }
 return merge(found);
}
module.exports={providerBreaks,markers,merge,detect,overlap,usedRanges,alreadyUsed};
