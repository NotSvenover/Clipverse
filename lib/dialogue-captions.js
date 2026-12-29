'use strict';

// Work in the same output centiseconds as short-captions, including at a cut
// through a highlighted word. No speech, name or pickup time is inferred here.
const ticks=seconds=>Math.round(seconds*100);
const pair=n=>String(n).padStart(2,'0');
const time=t=>Math.floor(t/360000)+':'+pair(Math.floor(t/6000)%60)+':'+pair(Math.floor(t/100)%60)+'.'+pair(t%100);
function clock(value){
 const [h,m,s,cs]=value.split(/[:.]/).map(Number);
 return ((h*60+m)*60+s)*100+cs;
}
function interval(row){
 if(!Number.isFinite(row?.at)||row.at<0||!Number.isFinite(row.duration)||row.duration<=0)return;
 const start=ticks(row.at),end=ticks(row.at+row.duration);
 if(start<end&&end<3600000)return {start,end};
}

// Restrict this pass to the generated CLAUGH rows. Keep hand-placed text,
// hooks, shadows, highlight overrides and invisible reveal reservations intact.
const caption=/^Dialogue: 0,(\d:\d\d:\d\d\.\d\d),(\d:\d\d:\d\d\.\d\d),Caption,,0,0,0,,\{\\pos\(540,(1196|1308)\)\\fs(\d+)\\blur0\.7\}(.*)$/;
function position(line,shots,standardFace){
 const match=line.match(caption);
 if(!match)return [line];
 const [,from,to,y,size,text]=match;
 const start=clock(from),end=clock(to);
 let spans=shots.filter(s=>s.start<end&&s.end>start);
 if(!spans.length||end<=start)return [line];
 // At 82% horizontal scale ten full ems of Arial Black fit the centred
 // safe width at 111. Count narrow glyphs as half and include reservations.
 const full=text.replace(/\{[^}]*\}/g,'').split('\\N');
 const enlarge=standardFace&&size==='93'&&full.every(row=>/^[ -~]+$/.test(row)&&
  row.length+row.replace(/[ I!.,']/g,'').length<=20);
 const parts=[];
 function add(a,b,shot){
  if(a>=b)return;
  const body='{\\pos(540,'+(shot?.y??y)+')\\fs'+(enlarge&&shot?.emphasis?111:size)+'\\blur0.7}'+text;
  if(parts.at(-1)?.body===body)parts.at(-1).end=b;
  else parts.push({start:a,end:b,body});
 }
 // A brief white hold at the end of a word should not flash at a new
 // position for a handful of frames immediately before disappearing.
 if(spans.length>1&&end-start<=15&&!text.includes('\\1c')&&spans[0].start<=start)
  spans=[{...spans[0],end}];
 let cursor=start;
 for(const shot of spans){
  add(cursor,shot.start);
  cursor=Math.min(end,shot.end);
  add(Math.max(start,shot.start),cursor,shot);
 }
 add(cursor,end);
 return parts.map(s=>'Dialogue: 0,'+time(s.start)+','+time(s.end)+',Caption,,0,0,0,,'+s.body);
}

const handset='m 3 2 b 9 0 15 0 18 2 l 24 16 b 25 19 23 21 17 26 b 20 34 27 41 35 44 l 43 37 b 46 36 58 41 60 43 l 60 56 b 60 62 48 62 37 58 b 19 51 9 40 3 24 b 0 16 0 6 3 2';
const green='\\bord3\\p1\\1c&H95F879&';
const shake='\\frz-9\\t(0,100,\\frz9)\\t(100,190,\\frz-9)\\t(190,275,\\frz0)\\fad(40,70)';
const pulse='\\t(0,165,\\fscy42)\\t(165,300,\\fscy115)\\t(300,460,\\fscy62)\\t(460,640,\\fscy108)\\t(640,760,\\fscy46)\\t(760,960,\\fscy110)\\fad(60,140)';
function label(text){
 // Anchor on the left so wide names can never collide with the handset.
 const width=Array.from(text).reduce((n,c)=>n+(/[ ijlI'.’]/.test(c)?.27:/[MWmw]/.test(c)?.85:
  /[A-Z]/.test(c)?.68:/[a-z0-9_-]/.test(c)?.52:1.12),0);
 const size=Math.min(73,Math.floor(560/width));
 const x=580-Math.round(width*size/2);
 return {x,size,font:'\\fnArial\\b1\\fs'+size+'\\bord5\\1c&HFFFFFF&'};
}
function badgeLines(badge,lines){
 const span=interval(badge);
 if(!span)return [];
 const {start,end}=span;
 // Leave the upper strip to an existing title, layer or manual caption.
 if(lines.some(line=>{
  if(!line.startsWith('Dialogue:'))return false;
  const [,a,b]=line.split(',',3);
  if(!b||clock(a)>=end||clock(b)<=start)return false;
  const pos=line.match(/\\(?:pos|move)\([\d.]+,([\d.]+)/);
  const radius=(Number(line.match(/\\fs(\d+)/)?.[1])||90)*line.split('\\N').length*.6+20;
  return pos&&Math.abs(Number(pos[1])-340)<radius+65;
 }))return [];
 const connected=Number.isFinite(badge.connectedAt)&&badge.connectedAt>=badge.at?
  Math.min(end,ticks(badge.connectedAt)):end;
 let name=typeof badge.name==='string'?badge.name.normalize('NFC').trim().replace(/ +/g,' '):'';
 if(!/^\p{L}[\p{L}\p{M}\p{N} ._’'-]{0,23}$/u.test(name)||label('Calling '+name).size<38)name='';
 const out=[];
 function add(a,b,alignment,tags,text){
  if(a<b)out.push('Dialogue: 3,'+time(a)+','+time(b)+',Caption,Call,0,0,0,,{\\an'+alignment+
    '\\shad0\\fscx100\\fscy100'+tags+'}'+text);
 }
 const calling=name?'Calling '+name:'Calling';
 const ring=label(calling);
 // Keep a steady handset after the first few rings on a long wait.
 for(let a=start;a<connected;){
  const b=a-start>=4*69?connected:Math.min(a+69,connected);
  add(a,b,5,'\\pos('+(ring.x-48)+',326)'+green+shake,handset);
  a=b;
 }
 add(start,connected,4,'\\move('+ring.x+',356,'+ring.x+',326,0,170)'+ring.font+'\\fad(90,70)',calling);
 if(connected<end){
  const answer=label(name);
  if(name)add(connected,end,4,'\\pos('+answer.x+',326)'+answer.font+'\\fad(55,140)',name);
  const center=name?answer.x-48:540;
  [18,38,53,31,16].forEach((h,i)=>add(connected,end,5,'\\pos('+(center+(i-2)*12)+',326)'+green+pulse,'m 0 0 l 7 0 7 '+h+' 0 '+h));
 }
 return out;
}

function decorate(ass,plan){
 if(!ass||!plan)return ass;
 const newline=ass.includes('\r\n')?'\r\n':'\n';
 let lines=ass.split(newline);
 if(!plan.manualCaptions&&Array.isArray(plan.shots)){
  const shots=[];
  for(const shot of plan.shots){
   const span=interval(shot);
   if(!span||!['split','archive','wide','focus','reaction'].includes(shot.kind))continue;
   shots.push({...span,y:['split','archive'].includes(shot.kind)?936:1308,emphasis:shot.emphasis===true});
  }
  shots.sort((a,b)=>a.start-b.start);
  if(shots.length&&!shots.some((s,i)=>i&&shots[i-1].end>s.start)){
   const standardFace=ass.includes('Style: Caption,Arial Black,100,');
   lines=lines.flatMap(line=>position(line,shots,standardFace));
  }
 }
 if(plan.badge&&!ass.includes(',Caption,Call,')){
  const extra=badgeLines(plan.badge,lines);
  if(extra.length)lines.splice(lines.length-(lines.at(-1)===''),0,...extra);
 }
 return lines.join(newline);
}
// An uncertain name next to the caller label reads as a second identity.
// Only omit an unverified vocative at pickup. The original, its review
// flag and its audio stay in the project. Never substitute the badge name.
function presentation(clip,plan){
 const label=plan.badge;
 if(!label?.name||!Number.isFinite(label.connectedAt)||plan.manualCaptions||!clip.captionCheckText||
   clip.hideCaptions||clip.locks?.captions||!clip.captions?.length)return clip;
 const at=clip.start+label.connectedAt;
 const captions=clip.captions.map(row=>{
  if(Math.abs(row.start-at)>.08||row.manual||row.translated||row.locked||row.timing!=='duration'||
    row.words?.length<2||!row.words?.[0]?.checkText||row.words.some(w=>w.manual||w.locked)||
    !/^[A-Z][\p{L}’-]{1,14},$/u.test(row.words[0].text)||!require('./short-captions').timedWords(row))return row;
  const [first,...words]=row.words;
  if(first.text.slice(0,-1).toLowerCase()===label.name.toLowerCase()||words.some(w=>w.checkText))return row;
  const text=words.map(w=>w.text).join(' ');
  if(!/^(?:what['’]?s up|what['’]?s good|hello|hi|hey|can you hear me)[?!.]*$/i.test(text))return row;
  return {...row,start:words[0].start,words,text};
 });
 return captions.some((r,i)=>r!==clip.captions[i])?{...clip,captions}:clip;
}
module.exports={decorate,presentation};
