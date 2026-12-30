// Shared by the editor and PATCH. Legacy projects keep their existing visibility.
(function(){
'use strict';
const cleanStyle=Object.freeze({titleStyle:'story',titlePlacement:'overlay',titlePoster:false});
const defaults=Object.freeze({
 titleX:540,titleFont:'TikTok Sans Black',titleOutline:4,titleColor:'FEFEFE',titleAccentColor:null,
 titleManualPosition:false,titleManualBreak:0,titleStart:0,titleEnd:null,
 titleEmojiScale:1,titleEmojiX:0,titleEmojiY:0
});
const modes=['on','off','auto'];
function mode(doc){
 return modes.includes(doc.titleMode)?doc.titleMode:doc.hookEnabled===false?'off':'on';
}
function decision(input){
 if(typeof input?.enabled!=='boolean'||typeof input.code!=='string'||typeof input.reason!=='string')return null;
 const {enabled,code,reason,hook,hookAccent}=input;
 if(enabled&&(typeof hook!=='string'||!hook.trim()||hook.length>90))return null;
 return {enabled,code:code.slice(0,64),reason:reason.slice(0,300),skip:!enabled,
  hook:enabled?hook:'',hookAccent:enabled&&typeof hookAccent==='string'?hookAccent.slice(0,90):''};
}
function options(input,clip,clock=clip){
 const read=(key,valid,fallback=defaults[key])=>valid(input[key])?input[key]:valid(clip[key])?clip[key]:fallback;
 const number=(key,min,max)=>Math.min(max,Math.max(min,read(key,Number.isFinite)));
 const color=value=>typeof value==='string'&&/^[\da-f]{6}$/i.test(value);
 const choice=decision(input.titleDecision)??decision(clip.titleDecision);
 // A legacy manual import only supplies the new headline. A fresh, empty
 // draft has no automatic decision yet. Do not revive a deliberately hidden title.
 const firstTitle=clip.directDraft&&clip.titleMode==='auto'&&!choice&&!clip.hook&&!clip.locks?.title&&
  input.hookEnabled===undefined&&typeof input.hook==='string'&&input.hook.trim()&&input.hook.length<=90;
 const titleMode=modes.includes(input.titleMode)?input.titleMode:firstTitle?'on':
  typeof input.hookEnabled==='boolean'&&input.hookEnabled!==clip.hookEnabled?mode(input):mode(clip);
 const auto=titleMode==='auto'&&choice;
 const limit=(typeof module==='object'?require('./cut-order'):globalThis.cvCut).editLimit(clock);
 const start=number('titleStart',0,limit);
 const end=read('titleEnd',v=>v===null||Number.isFinite(v));
 return {
  titleMode,titleDecision:choice,hookEnabled:auto?choice.enabled:titleMode==='on',
  hook:auto?choice.hook:read('hook',s=>typeof s==='string'&&s.length<=90,''),
  hookAccent:read('hookAccent',s=>typeof s==='string',auto?choice.hookAccent:'').slice(0,90),
  titleFont:read('titleFont',s=>['TikTok Sans Black','Arial Black','Verdana','Georgia'].includes(s)),
  titleX:Math.round(number('titleX',0,1080)),titleOutline:Math.round(number('titleOutline',0,12)),
  titleColor:read('titleColor',color),titleAccentColor:read('titleAccentColor',v=>v===null||color(v)),
  titleManualPosition:read('titleManualPosition',v=>typeof v==='boolean'),
  titleManualBreak:Math.round(number('titleManualBreak',0,90)),
  titleStart:start,titleEnd:end>start?Math.min(limit,end):null,
  titleEmojiScale:number('titleEmojiScale',.6,1.35),
  titleEmojiX:Math.round(number('titleEmojiX',-8,80)),titleEmojiY:Math.round(number('titleEmojiY',-40,40))
 };
}
function resetStyle(doc){
 Object.assign(doc,defaults,{
  ...cleanStyle,titleTint:'claugh',titleScale:1,
  titleY:['camera','viral'].includes(doc.layout)&&!doc.gameTop?768:330,hookAccent:''
 });
}
function request(doc){
 const {segments,captions,speed}=doc;
 return {segments,captions,speed,start:Math.min(...segments.map(s=>s.start)),end:Math.max(...segments.map(s=>s.end))};
}
function apply(doc,result){
 const choice=decision(result);
 if(!choice||doc.locks?.title)return false;
 const suffix=doc.hook?.match(/(?:\s*[💀😭😂]\uFE0F?){1,2}$/u);
 if(choice.enabled&&suffix&&doc.hook.slice(0,suffix.index).trim()===choice.hook)choice.hook=doc.hook;
 const keepAccent=doc.hook===choice.hook||doc.hookAccent==='-';
 Object.assign(doc,{titleMode:'auto',titleDecision:choice,hookEnabled:choice.enabled,
  hook:choice.hook,hookAccent:keepAccent?doc.hookAccent:choice.hookAccent});
 return true;
}
function preset(doc,settings){
 const owner=typeof module==='object'?require('./versions'):globalThis.cvVersions;
 for(const [key,value] of Object.entries(settings)){
  if(owner?.isProtected?.(doc,key))continue;
  if(doc.locks?.title&&/^(title|hook)/.test(key))continue;
  if(doc.titleManualPosition&&['titleX','titleY','titlePlacement'].includes(key))continue;
  doc[key]=value;
 }
}
// Rebuild the suggestion from the same clock as the render. Excluded footage
// must not contribute an opening, spoil the reveal or invalidate a later beat.
function review(doc,clip={}){
 const {montageCaptions}=typeof module==='object'?require('../lib/short-captions'):globalThis.clipverseCaptions;
 const {recommend}=typeof module==='object'?require('../lib/story-title'):globalThis.cvStoryTitle||{};
 if(!recommend)return {enabled:false,skip:true,code:'unavailable',hook:'',hookAccent:'',
  reason:'Titeladvies kon niet laden. Vraag opnieuw advies of typ zelf een titel.'};
 const speed=doc.speed??1;
 const scale=x=>({...x,start:x.start/speed,end:x.end/speed});
 const captions=montageCaptions(doc).map(c=>({...scale(c),words:c.words?.map(scale)}));
 let end=0;
 const beats=[];
 for(const part of doc.segments){
  for(const beat of Array.isArray(clip?.narrative?.beats)?clip.narrative.beats:[]){
   const start=Math.max(part.start,beat.start),stop=Math.min(part.end,beat.end);
   if(stop>start)beats.push(scale({start:end+start-part.start,end:end+stop-part.start}));
  }
  end+=part.end-part.start;
 }
 return recommend({captions,start:0,end:end/speed,narrative:{beats,warnings:clip?.narrative?.warnings},
  sensitive:clip?.sensitive,unresolved:clip?.unresolved,uncertainSpeech:clip?.uncertainSpeech});
}
function recut(before,next,clip){
 if(next.titleMode!=='auto'||next.locks?.title||before.titleMode!=='auto')return false;
 if(before.speed===next.speed&&JSON.stringify(before.segments)===JSON.stringify(next.segments)&&
    JSON.stringify(before.captions)===JSON.stringify(next.captions))return false;
 return apply(next,review(next,clip));
}
const api={cleanStyle,options,mode,apply,request,resetStyle,defaults,preset,recut,review};
if(typeof module==='object')module.exports=api;
else globalThis.cvTitles=api;
})();
