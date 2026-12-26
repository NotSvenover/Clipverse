// Plan a silent reaction on the source clock before FFmpeg flattens the cut.
// This file handles time and wording only. Paths never enter drafts or the UI.
(function(){
 'use strict';
 const server=typeof module==='object';
 const order=server?require('./cut-order'):globalThis.cvCut;
 const clean=t=>String(t||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const round=n=>+n.toFixed(3);
 const missing='De zin bij het tussenbeeld ontbreekt of is ingekort. Herstel de zin of vervang het tussenbeeld.';
 const short='Te weinig ruimte voor het tussenbeeld en de reactie. Verleng dit gedeelte of vervang het tussenbeeld.';
 const outside='Het tussenbeeld valt buiten deze montage. Kies een eerdere start of maak het startveld leeg.';
 function suggest(clip){
  const item=clip.cutaway;
  if(!item||clip.hideCutaway)return {};
  const web=item.id?.startsWith('tenor:');
  const list=clip.captions??[],source=order.runs(clip.segments??[clip]);
  const speed=clip.speed??1;
  // Pick the original trigger first. Removing it must never move a reaction
  // onto a different speaker who happens to use the same word.
  const cue=web?list.find(c=>Math.abs(c.start-item.after)<.06):
   list.find(c=>c.start>=clip.peak-.45&&item.tag&&(' '+clean(c.text)+' ').includes(' '+item.tag+' '));
  if(!cue)return {warning:missing};
  const i=source.findIndex(p=>cue.start>=p.start-1e-6&&cue.end<=p.end+1e-6);
  if(i<0)return {warning:missing};
  const run=source[i],offset=order.offset(source,i);
  const local=t=>(t-run.start+offset)/speed;
  const end=local(run.end);
  if(web){
   const at=local(cue.words?.at(-1)?.end??cue.end)+.04;
   const sourceLength=Math.min(item.length,1.375);
   const extra=Number.isFinite(clip.cutawayExtra)?Math.min(1.5,Math.max(0,clip.cutawayExtra)):0;
   const length=Math.min(sourceLength+extra,end-at-.8);
   const seek=item.seek;
   if(!Number.isFinite(seek)||seek<0||seek>4||!Number.isFinite(sourceLength)||sourceLength<.7)return {warning:missing};
   if(!Number.isFinite(at)||at<.35||!Number.isFinite(length)||length<.7)return {warning:short};
   return {interval:{at:round(at),length:round(length),seek,web:true,...(length>sourceLength?{sourceLength}:{})}};
  }
  const terms=item.tag.split(' '),words=cue.words||[];
  const idx=words.findIndex((_,j)=>terms.every((t,k)=>clean(words[j+k]?.text)===t));
  const reply=list[list.indexOf(cue)+1];
  const quick=reply&&reply.start<run.end&&terms.length>1&&(reply.start-cue.end)/speed<.35&&(cue.end-cue.start)/speed<1.3;
  const at=Math.max(offset/speed+.4,idx<0?local(cue.end)-.25:local(words[quick?idx:idx+terms.length-1].start)+.05);
  const until=Math.min(end-.75,at+1.23,quick?local(reply.start)+.1:Infinity);
  if(!Number.isFinite(until-at)||until-at<.55)return {warning:short};
  return {interval:{at:round(at),length:round(until-at)}};
 }
 function adjust(clip,interval){
  if(!interval||clip.cutawayStart==null&&clip.cutawayLimit==null)return interval;
  const at=clip.cutawayStart??interval.at;
  const length=+Math.min(clip.cutawayLimit??interval.length,interval.length,order.playbackDuration(clip)-at).toFixed(5);
  if(!(length>=.04))return;
  return {...interval,at,length,...(interval.sourceLength?{sourceLength:Math.min(length,interval.sourceLength)}:{})};
 }
 function inspect(clip){
  if(!clip.cutaway||clip.hideCutaway)return {};
  if(clip.outputRatio&&clip.outputRatio!=='9:16'||!['blur','speaker','auto','viral'].includes(clip.layout))
   return {warning:'Voor dit tussenbeeld heb je 9:16 met een vervaagde achtergrond nodig.'};
  const choice=clip.reactionPlan??suggest(clip);
  if(!choice.interval)return choice;
  const interval=adjust(clip,choice.interval);
  return interval?{interval}:{warning:outside};
 }
 const api={suggest,adjust,inspect};
 if(server)module.exports=api;else globalThis.cvReaction=api;
})();
