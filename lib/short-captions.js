(function(){
const zones={
  reels:{left:84,right:172,top:220,bottom:400},
  tiktok:{left:76,right:168,top:200,bottom:385},
  shorts:{left:76,right:146,top:180,bottom:330}
};

const styleFormat='Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding';
const clean=text=>text.normalize('NFC').replace(/[{}\\]/g,'').replace(/\s+/gu,' ').trim();
const normalized=text=>clean(text).replace(/\s+([,.!?;:])/gu,'$1');
const punctuation=/[.!?…]["'”’)]*$/u;

function time(seconds){
  const cs=Math.round(Math.max(0,seconds)*100);
  return [Math.floor(cs/360000),String(Math.floor(cs/6000)%60).padStart(2,'0'),String(Math.floor(cs/100)%60).padStart(2,'0')].join(':')+'.'+String(cs%100).padStart(2,'0');
}

function timedWords(segment){
  const words=segment.words;
  if(!words?.length || normalized(words.map(word=>word.text).join(' '))!==normalized(segment.text))return null;
  if(words.some((word,i)=>!Number.isFinite(word.start)||!Number.isFinite(word.end)||word.end<=word.start||
    word.start<segment.start-.03||word.end>segment.end+.03||(i&&word.start<words[i-1].end-.001)))return null;
  return words;
}

function timestampedSegments(chunks,duration){
  const segments=[];
  let omitted=0;
  for(const chunk of chunks){
    const text=chunk.text.trim();
    if(!text)continue;
    const [start,end]=chunk.timestamp||[];
    if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||start>=duration||end<=start||end>duration+.03){
      omitted++;
      continue;
    }
    segments.push({start,end:Math.min(end,duration),text});
  }
  return {segments,omitted};
}

function sparseSegment(segment){
  const count=clean(segment.text).split(' ').filter(Boolean).length;
  return !timedWords(segment)&&segment.end-segment.start>Math.max(5,count*.85+1.5);
}

function groups(words,limit=5){
  const result=[];
  let group=[];
  for(const [index,word] of words.entries()){
    if(group.length>=limit || (group.length>=2 && (punctuation.test(group.at(-1).text) || word.start-group.at(-1).end>.28))){
      result.push(group);
      group=[];
    }
    group.push(word);
    if(index===words.length-1)result.push(group);
  }
  const last=result.at(-1);
  const prior=result.at(-2);
  if(last?.length===1 && prior?.length>=3 && !punctuation.test(prior.at(-1).text) && last[0].start-prior.at(-1).end<=.28){
    last.unshift(prior.pop());
  }
  return result;
}

function adaptivePhrases(words,limit,width,size){
  const phrases=[];
  let phrase=[];
  for(const word of words){
    const previous=phrase.at(-1);
    if(previous&&(phrase.length>=limit||punctuation.test(previous.text)||
      word.start-previous.end>=.25||word.end-phrase[0].start>2.2||
      wrap([...phrase,word].map(item=>item.text),width,size).size<Math.min(48,size))){
      phrases.push(phrase);
      phrase=[];
    }
    phrase.push(word);
  }
  if(phrase.length)phrases.push(phrase);
  return phrases;
}

function wrap(words,width,maxSize){
  // Conservative bound for Arial, independent of OS font metrics.
  const length=line=>Array.from(line.join(' ')).reduce((sum,c)=>sum+(/[MW@%]/u.test(c)?1.05:/[Iil .,'!]/u.test(c)?.48:.94),0);
  let lines=[words], widest=length(words);
  const needsWrap=widest*maxSize>width;
  for(let i=1;needsWrap&&i<words.length;i++){
    const proposal=[words.slice(0,i),words.slice(i)];
    const candidate=Math.max(...proposal.map(length));
    if(candidate<widest){lines=proposal;widest=candidate;}
  }
  return {lines,size:Math.min(maxSize,Math.floor(width/Math.max(1,widest)))};
}

function safeZone(clip){
  const zone=zones[clip.safeZone]||zones.tiktok;
  const inset=clip.safeInset||0;
  return {left:zone.left+inset,right:zone.right+inset,top:zone.top+inset,bottom:zone.bottom+inset};
}

function goldTitle(clip) {
 return ['gold','story','card','vault'].includes(clip.titleStyle) && (!clip.outputRatio||clip.outputRatio==='9:16') &&
  clip.preset!=='original' && clip.hookEnabled!==false && !!clean(clip.hook||'');
}
function stageTitle(clip){return goldTitle(clip)&&clip.layout==='track'&&clip.titlePlacement==='stage'&&clip.titleStyle==='vault'}
function titleBands(clip){return goldTitle(clip)&&clip.titlePlacement!=='overlay'&&!stageTitle(clip)}
function goldLines(text,story=false){
 const words=clean(text).split(' ');
 const width=line=>Array.from(line).reduce((n,c)=>n+(/[MW@%]/u.test(c)?.95:/[ ilI.,!]/u.test(c)?.3:/[^\u0000-\u02FF]/u.test(c)?1:.59),0);
 let lines=[words.join(' ')];
 if(words.length>1&&width(lines[0])>(story?21:16)){
  let cost=Infinity;
  for(let i=1;i<words.length;i++){
   const a=words.slice(0,i).join(' '), b=words.slice(i).join(' ');
   const score=Math.abs(width(a)*.875-width(b))+(/\b(the|a|an|de|het|een)$/i.test(a)?8:0);
   if(score<cost){cost=score;lines=[a,b];}
  }
 }
 return lines.map((line,i)=>({line,y:lines.length===1?99:i?141:68,
  size:Math.min(lines.length===1?86:i?94:82,Math.floor(1050/Math.max(1,width(line))))}));
}
// TikTok Sans Black advances in thousandths of an em, ASCII 32–126.
const vaultWidths=[247,414,550,688,630,1017,781,314,434,434,521,689,342,437,342,438,694,510,653,655,701,638,667,569,699,667,342,369,689,689,689,627,993,735,706,749,753,611,579,776,794,348,608,751,579,960,794,826,690,826,719,673,616,757,715,1030,760,716,681,407,438,407,646,490,390,601,655,578,655,608,409,648,634,309,316,623,309,917,634,650,655,655,434,545,398,619,600,828,627,617,552,442,332,442,689];
const vaultMeasure=s=>Array.from(s).reduce((n,c)=>n+(vaultWidths[c.codePointAt(0)-32]??1050),0)*.00089;
const titleIcon=/(💀|😭)\uFE0F?$/u;
function iconMetrics(icon){
 return icon==='😭'?{scale:1.32,gap:.31}:{scale:.96,gap:.2};
}
function vaultLines(hook,scale,zone){
 const measure=line=>{
  const icon=line.match(titleIcon)?.[1];
  if(!icon)return vaultMeasure(line);
  const label=line.slice(0,line.lastIndexOf(icon)).trimEnd();
  const {scale,gap}=iconMetrics(icon);
  return vaultMeasure(label)+scale+(label?gap:0);
 };
 const available=Math.max(300,1080-2*Math.max(zone.left,zone.right)-28);
 const words=hook.split(' ');
 let lines=[hook],best=Infinity;
 if(measure(hook)*76*scale>available){
  for(let i=1;i<words.length;i++){
   const a=words.slice(0,i).join(' '),b=words.slice(i).join(' ');
   if(titleIcon.test(b)&&b.length<=3)continue;
   const score=Math.abs(measure(a)*.875-measure(b))+(words.length>=5&&i===words.length-1?5:0)+(/\b(the|a|an|de|het|een|to|of)$/i.test(a)?4:0);
   if(score<best){best=score;lines=[a,b]}
  }
 }
 const size=Math.floor(Math.min(76*scale,available/Math.max(...lines.map(measure))));
 return {lines,size};
}
// Prefer a subject, an action and a concrete detail, in that order.
function semanticAccent(hook,creator='',hint=''){
 if(!hook||/^here we go[!.]?$/i.test(hook.trim()))return '';
 const words=hook.match(/\$?\d+(?:,\d{3})+|[\p{L}\d]+(?:[’'][\p{L}]+)?/gu)||[];
 const limit=words.length<4?1:words.length<7?2:3;
 const stem=w=>w.toLowerCase().replace(/['’]s$/,'');
 const selected=[];
 const add=w=>{
  if(!w||selected.length>=limit||selected.includes(w)||words.filter(x=>stem(x)===stem(w)).length>1)return;
  selected.push(w);
 };
 const proper=words.find(w=>creator&&stem(w)===stem(creator.trim().split(' ')[0]))||
  words.find(w=>/^[A-Z]/.test(w)&&!/^(?:I|A|An|In|On|At|From|With|During|Would|Should|The|His|Her|They|He|She|You|What|How|Who|Why|When|That|This|Can|Did|Is|It|My|One|These|Someone|Nobody|Where|All|Do|We|No|Yes|Which|Could|Was|Are|So)$/i.test(w));
 const action=words.find(w=>/^(?:sign|jumpscared|happened|laugh)$/i.test(w))||words.find(w=>/^(?:sign|asked|pick|chose|forgot|lost|broke|bites?|bit|ate|jumped|scared|terrified|screamed|won|wins?|roasted|laugh|laughs|cheating|explains?|tricked|missed|caught|told|panicked|stole|guessed|read|happened|wearing|ruined|believe|cost|paid|beat|banned|jumpscared|jumpscare|said|failed|saved|explain|picked|brought|used|tried|watched|made|stopped|started|finishes|finish)$/i.test(w));
 const detail=words.filter(w=>!/^(?:during|which|would|could|should|when|who|where|why|do|does|call|are|there|from|than|while|before|after|the|his|her|that|my|a|an|in|to|on|at|it|of|for|this|got|he|she|and|or|no|was|with|went|just|how|you|did|out|up|their|your|him|them|about|is|it’s|now|they|why|me|like|can|what|here|there|one|all)$/i.test(w)&&w!==proper&&w!==action);
 const hints=(hint||'').toLowerCase().split(/[\s,]+/);
 add(proper);
 const amount=words.find(w=>/^\$/.test(w));
 if(amount)add(amount);
 add(detail.findLast(w=>w!==amount&&hints.includes(w.toLowerCase()))||detail.at(-1));
 add(action);
 add(detail.at(-2));
 return selected.map(w=>w.replace(/,/g,'')).join(',');
}
function titleWords(hook,manual,style){
 hook=clean(hook||'');
 const key=w=>w.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
 const selected=(manual||'').trim()||(style==='vault'?semanticAccent(hook):'');
 const match=(style==='vault'&&hook.match(/\b(this pig[’']s name|in the movie|the roast|on match point|the right movie|this photo|life advice|no mercy|ski lift|wrong crowd)\b/i))||hook.match(/\b(?:weigh in|no way|last second|world record|one more|match point|top (?:\d+|two|three|five|ten)|overtime|checkmate|one chance|last chance|one job|blow it|lock in|pulling out|tree sentinel|chess|laatste kans|schaakmat)\b/i)||
  hook.match(/\b(?:laughing|laughs?|count|road|setting|AI|hairline|haircut|barber|comeback|blink|blinks|clutch|rage|scared|terrified|controller|headshot|champion|nightmare|accident|roast|prank|screaming|betrayal|impossible|insane|crash|boss|million|seconds|record|challenge|pizza|ghost|chips?)\b/i)||
  hook.match(/(?<=^Who[’']s )[A-Z][a-z]{2,15}\b/u);
 return new Set((selected?selected.split(/[,\s]+/):match?match[0].split(' '):[]).map(key).filter(Boolean));
}
// Most frequent colors sampled from the CLAUGH mark, smile and background.
const titlePalette={claugh:'FE7C6A',ice:'63D9FF',red:'FF5058',coral:'FF8075',rose:'E8758A',salmon:'FF9A88',berry:'D95D70',yellow:'FFDF25',mint:'4AFFB2',pink:'FF78CB',orange:'FF923A'};
function titleColor(key='claugh'){
 return Object.hasOwn(titlePalette,key)?titlePalette[key]:titlePalette.ice;
}
function titleInks(key='claugh'){
 return {accent:titleColor(key),base:key==='claugh'?'FEFEFE':'FFFFFF',outline:key==='claugh'?'040509':'08080C'};
}
const assColor=rgb=>rgb.slice(4)+rgb.slice(2,4)+rgb.slice(0,2);
const customCry=typeof module==='object'?(()=>{try{return require('../data/title-cry.json')}catch{return null}})():globalThis.clipverseCry;
// Draw supported trailing emoji in ASS so exports do not depend on colour font support.
function titleEmoji(icon,x,y,size,draw=()=>{}){
 const outline='100A09',dark='301B18';
 const layers=[];
 const path=(color,shape,border=0)=>{
  layers.push({color,shape,border});
  draw('{\\an7\\pos('+Math.round(x)+','+Math.round(y-size/2)+')\\shad0\\bord'+border+'\\3c&H'+assColor(outline)+'&\\1c&H'+assColor(color)+'&\\fscx'+size+'\\fscy'+size+'\\p1}'+shape+'{\\p0}');
 };
 if(icon==='😭'&&customCry?.length){
  for(const item of customCry)path(item.color,item.shape);
 }else if(icon==='💀'){
  path('FFFCF5','m 50 4 b 110 4 106 71 79 74 l 77 88 b 76 98 24 98 23 88 l 21 74 b -6 71 -10 4 50 4',3);
  path(dark,'m 28 39 b 44 36 49 63 29 64 b 13 65 11 42 28 39 m 72 39 b 89 42 87 65 71 64 b 51 63 56 36 72 39 m 50 60 l 57 73 43 73 m 36 96 l 37 81 41 96 m 48 97 l 50 81 52 97 m 59 96 l 63 81 64 96');
 }else{
  // Rounded cheeks, raised brows and two translucent-looking streams of tears.
  const oval=(x,y,w,h)=>('m '+x+' '+(y-h)+' b '+(x+1.33*w)+' '+(y-h)+' '+(x+1.33*w)+' '+(y+h)+' '+x+' '+(y+h)+' b '+(x-1.33*w)+' '+(y+h)+' '+(x-1.33*w)+' '+(y-h)+' '+x+' '+(y-h)).replace(/-?\d+\.\d+/g,n=>Math.round(Number(n)));
  const shades=['DC8B17','F6AA1F','FFBD21','FFCA25','FFD32D','FFDB39','FFE34D','FFE962','FFEF79','FFF48F','FFF8A6','FFFBC0','FFFDDA','FFFFF1'];
  shades.forEach((color,i)=>path(color,oval(50,49-i*2.35,48-i*2.2,48-i*2.72),i?0:1));
  path('69320F','m 7 47 b 9 23 32 19 39 40 b 26 26 15 34 7 47 m 93 47 b 91 23 68 19 61 40 b 74 26 85 34 93 47');
  path('A1571B',oval(50,71,12,16));
  path('381917',oval(50,71,11,15));
  path('713635',oval(50,76,8,8));
  path('A4604A',oval(50,79,6,4));
  path('FFFAE9','m 41 68 b 42 54 58 54 59 68 b 54 69 46 69 41 68');
  for(const x of [24,76]){
   const stream=(color,w,top,bottom)=>path(color,['m',x-w,top,'l',x+w,top,x+w,bottom,x-w,bottom].join(' '));
   stream('2D5A76',9,46,98);
   stream('328DC0',8,47,98);
   stream('5CC7F6',6,47,98);
   stream('8BDEFF',4,47,97);
   path('C5F2FF',oval(x-3,72,2,24));
   path('381B16',['m',x-11,49,'b',x-10,39,x+10,39,x+11,49,'b',x+4,46,x-4,46,x-11,49].join(' '));
  }
 }
 return layers;
}
function titleAccent(hook,manual,style,tint){
 const ink=titleInks(tint);
 const bgr=assColor(ink.accent);
 const reset=style==='vault'?assColor(ink.base):'FFFFFF';
 const key=w=>w.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
 const words=titleWords(hook,manual,style);
 const seen=new Set();
 return line=>line.split(' ').map(word=>{
  if(!words.has(key(word)))return word;
  if(style==='vault'&&(seen.has(key(word))||seen.size>=3))return word;
  seen.add(key(word));
  return '{\\b700\\1c&H'+(style==='vault'?bgr:'18E9FF')+'&}'+word+'{\\b0\\1c&H'+reset+'&}';
 }).join(' ');
}
function imageEdge(clip){
 const info=clip.inputMedia;
 if(clip.layout!=='blur'||clip.preset!=='viral-streamer'||!info?.width||!info.height||clip.titlePlacement!=='overlay'||![768,330,300,undefined].includes(clip.titleY))return;
 const aspect=info.width*(info.sar||1)*(clip.shared?.w||1)/info.height/(clip.dialogueContrast&&clip.trimFooter>0&&clip.trimFooter<.2?1-clip.trimFooter:1);
 if(aspect<.85)return;
 return 960-Math.round(540/aspect);
}
function captionsFor(clip,insert){
  if(clip.hideCaptions)clip={...clip,captions:[]};
  const zone=safeZone(clip);
  const wide=clip.outputRatio&&clip.outputRatio!=='9:16'&&clip.outputRatio!=='original';
  const width=1080-zone.left-zone.right-48;
  const center=clip.captionStyle==='claugh';
  const dynamic=!center&&clip.captionProfile==='dynamic';
  const size=Math.round((wide?1.45:1)*(clip.captionSize??(clip.captionStyle==='minimal'?50:76)));
  const accent=/^[0-9a-f]{6}$/i.test(clip.accent)?clip.accent.match(/../g).reverse().join(''):dynamic?'38DEFF':'4CCCDF';
  const seam=!center&&(goldTitle(clip)||clip.gameTop||clip.preset==='viral-streamer')&&clip.layout==='camera'&&!clip.captionBottom;
  const x=seam?540:Math.round((1080+zone.left-zone.right)/2);
  const bottom=Math.min(clip.layout==='headline'?780:1920,Math.max(zone.bottom,clip.captionBottom||0));
  const y=seam?(clip.gameTop?(titleBands(clip)?1046:1152):(titleBands(clip)?874:1350)):1920-bottom;
  const dialogue=[],preview=[],warnings=new Set();
  const elapsed=t=>time(t-clip.start);
  const emit=(layer,from,to,style,text)=>{
    if(elapsed(from)===elapsed(to))return;
    dialogue.push('Dialogue: '+[dynamic&&style==='Caption'?1:layer,elapsed(from),elapsed(to),style,'',0,0,0,'',text].join(','));
    if(style==='Caption'&&dynamic){
      const shadow=text.replace(/\\pos\((\d+),(\d+)\)/,(_,x,y)=>'\\pos('+x+','+(+y+4)+')\\blur4')
        .replace(/\{\\1c[^}]*\}/g,'');
      dialogue.push('Dialogue: '+[0,elapsed(from),elapsed(to),'CaptionShadow','',0,0,0,'',shadow].join(','));
    }
    if(layer!==1&&layer!==3)preview.push({from:Math.round((from-clip.start)*100)/100,to:Math.round((to-clip.start)*100)/100,style,text});
  };
  const original=clip.preset==='original'&&clip.layout!=='headline';
  const relevant=original?[]:clip.captions.filter(s=>s.end>clip.start&&s.start<clip.end).sort((a,b)=>a.start-b.start);
  const counts=new Map();
  for(const segment of relevant){
    const key=normalized(segment.text).toLowerCase();
    counts.set(key,(counts.get(key)||0)+1);
  }
  relevant.forEach((segment,index)=>{
    const from=Math.max(segment.start,clip.start);
    const to=Math.min(segment.end,clip.end,relevant[index+1]?.start??Infinity);
    if(to<Math.min(segment.end,clip.end)-.03)warnings.add('Overlappende captiontijdcodes. Controleer het transcript.');
    if(to<=from)return;
    let words=timedWords(segment);
    if(!words&&(segment.loopAdjusted||segment.timing==='estimated')&&!segment.manual&&clip.preset==='viral-streamer'&&!sparseSegment(segment)){
      const tokens=clean(segment.text).split(' ').filter(Boolean);
      const step=(segment.end-segment.start)/tokens.length;
      words=tokens.map((text,i)=>({text,start:segment.start+i*step,end:segment.start+(i+1)*step}));
      warnings.add('Geen woordtijden beschikbaar. Controleer de geschatte timing.');
    }
    if(dynamic&&words&&segment.timing==='estimated')warnings.add('Woordmarkering volgt geschatte tijden binnen het transcriptsegment.');
    if(!words){
      if(!segment.manual&&!dynamic&&sparseSegment(segment)){
        warnings.add('Onwaarschijnlijk lange captiontijdcode overgeslagen. Controleer het brontranscript.');
        return;
      }
      if(!segment.manual&&!dynamic&&counts.get(normalized(segment.text).toLowerCase())>=3){
        warnings.add('Herhaalde ASR-segmenten verborgen. Controleer of de spreker de tekst herhaalde.');
        return;
      }
      warnings.add('Ondertiteling gebruikt segmenttijdcodes. Controleer tekst en synchronisatie.');
      if(!segment.manual&&!dynamic&&(segment.start<clip.start-.05||segment.end>clip.end+.05)){
        warnings.add('Transcriptsegment over een clipgrens overgeslagen wegens ontbrekende woordtijdcodes.');
        return;
      }
    }
    const visible=words?.filter(word=>word.start>=from-.015&&word.end<=to+.015);
    if(words&&visible.length!==words.length)warnings.add('Woordtijdcodes raken een clipgrens of overlappen een volgend segment.');
    let phrases=words?groups(visible,clip.wordsPerGroup||5):[[{text:segment.text,start:from,end:to}]];
    if(dynamic&&!segment.manual){
      const tokens=clean(segment.text).split(' ').filter(Boolean);
      const step=(segment.end-segment.start)/Math.max(1,tokens.length);
      const timings=words?visible:tokens.map((text,i)=>({text,start:segment.start+i*step,end:segment.start+(i+1)*step}));
      phrases=adaptivePhrases(timings,clip.wordsPerGroup||5,width,size);
    }
    for(const phrase of phrases){
      const tokens=seam?(words?phrase.map(word=>clean(word.text)):clean(phrase[0].text).split(' ')):dynamic?phrase.map(word=>clean(word.text)):words?phrase.map(word=>clean(word.text).toLocaleUpperCase()):clean(phrase[0].text).toLocaleUpperCase().split(' ');
      if(!tokens.some(Boolean))continue;
      const wrapped=wrap(tokens,seam?920:width,size);
      if(!dynamic&&(wrapped.size<38 || (!words && tokens.length>16))){
        warnings.add('Te lang transcriptsegment voor twee leesbare regels. Splits en time het in de editor.');
        continue;
      }
      const begin=Math.max(from,phrase[0].start),end=Math.min(to,phrase.at(-1).end);
      if(end<=begin)continue;

      if(center){
        // Keep the first line still while spoken words reveal the second.
        let split=Math.ceil(tokens.length/2);
        const longestRow=i=>Math.max(tokens.slice(0,i).join(' ').length,tokens.slice(i).join(' ').length);
        for(let i=1;i<tokens.length;i++)if(longestRow(i)<longestRow(split)-2)split=i;
        const rows=tokens.length===1?[tokens]:[tokens.slice(0,split),tokens.slice(split)];
        const longest=Math.max(...rows.map(r=>Array.from(r.join(' ')).length));
        const font=Math.min(size,Math.floor(1320/Math.max(1,longest)));
        const seamY=clip.gameTop?1152:768;
        const overInsert=insert?.web&&begin-clip.start<insert.at+insert.length&&end-clip.start>insert.at;
        const cy=clip.captionBottom?1920-bottom:overInsert?1310:clip.layout==='camera'&&Math.abs((clip.titleY??0)-seamY)>180?seamY:1196;
        const reveal=(count,a,b)=>{
          if(b<=a)return;
          const one=rows.length===2&&count<=split;
          const py=one?cy-Math.round(font*.55):cy;
          const lines=rows.map((row,i)=>{
            const text=row.slice(0,Math.max(0,count-i*split)).join(' ');
            return text&&clip.emphasis&&i===rows.length-1?'{\\1c&H'+accent+'&}'+text+'{\\1c}':text;
          }).filter(Boolean);
          emit(0,a,b,'Caption','{\\pos(540,'+py+')\\fs'+font+'\\blur0.7}'+lines.join('\\N'));
        };
        if(words&&!segment.manual)phrase.forEach((word,i)=>reveal(i+1,Math.max(begin,word.start),Math.min(end,phrase[i+1]?.start??end,word.end+.2)));
        else reveal(tokens.length,begin,end);
        continue;
      }
      const base='{\\pos('+x+','+y+')\\fs'+wrapped.size+'}';
      const pop=clip.reducedMotion?'':dynamic?'{\\fscx98\\fscy98\\t(0,120,\\fscx100\\fscy100)}':
        end-begin>.45 && clip.captionStyle!=='minimal'?'{\\fscx83\\fscy96\\t(0,120,\\fscx87\\fscy100)}':'';
      const line=wrapped.lines.map(row=>row.join(' ')).join('\\N');
      // Build the phrase as it is spoken. Never show the next word in advance.
      if(clip.preset==='viral-streamer'&&words&&!segment.manual){
        for(const [active,word] of phrase.entries()){
          const a=Math.max(begin,word.start);
          const b=Math.min(end,phrase[active+1]?.start??end,word.end+.2);
          if(b<=a)continue;
          let index=0;
          const spoken=wrapped.lines.map(row=>row.flatMap(value=>{
            const i=index++;
            if(i>active)return [];
            return [i===active&&clip.emphasis?'{\\1c&H'+accent+'&}'+value+'{\\1c}':value];
          }).join(' ')).filter(Boolean).join('\\N');
          emit(0,a,b,'Caption',base+(active===0?pop:'')+spoken);
        }
        continue;
      }
      if(!words||!clip.emphasis){
        emit(0,begin,end,'Caption',base+pop+line);
        continue;
      }
      // Keep the same line breaks throughout the highlighted phrase.
      let cursor=begin;
      for(const [active,word] of phrase.entries()){
        const a=Math.max(begin,word.start,cursor),b=Math.min(end,word.end);
        if(b<=a)continue;
        emit(0,cursor,a,'Caption',base+line);
        let token=0;
        const highlighted=wrapped.lines.map(row=>row.map(value=>token++===active?'{\\1c&H'+accent+'&}'+value+'{\\1c}':value).join(' ')).join('\\N');
        emit(0,a,b,'Caption',base+((dynamic||active===0)?pop:'')+highlighted);
        cursor=b;
      }
      emit(0,cursor,end,'Caption',base+line);
    }
  });
  const hook=original||clip.hookEnabled===false?'':clean(clip.hook||'');
  if(hook&&goldTitle(clip)){
    const story=clip.titleStyle==='story';
    const titleY=imageEdge(clip)??(clip.titleY===768&&clip.layout!=='camera'&&clip.preset==='viral-streamer'?330:clip.titleY);
    if(clip.titleStyle==='vault'){
      const {lines,size}=vaultLines(hook.replace(titleIcon,' $1').replace(/ +/g,' ').trim(),clip.titleScale??1,zone);
      const center=stageTitle(clip)?(clip.titleY??348):titleBands(clip)?99:titleY??330;
      const ink=titleInks(clip.titleTint);
      const paint=titleAccent(hook,clip.hookAccent,'vault',clip.titleTint);
      lines.forEach((line,i)=>{
       const y=Math.round(center+(i-(lines.length-1)/2)*size*1.17);
       const icon=line.match(/(?:^|\s)(💀|😭)\uFE0F?$/u)?.[1];
       const label=icon?line.slice(0,line.lastIndexOf(icon)).trimEnd():line;
       const metrics=iconMetrics(icon),side=Math.round(size*metrics.scale),gap=Math.round(size*metrics.gap);
       const x=icon&&label?540-Math.round((side+gap)/2):540;
       if(icon){
        const left=Math.round(label?x+vaultMeasure(label)*size/2+gap:540-side/2);
        const mid=y;
        const layers=titleEmoji(icon,left,mid,side,shape=>emit(3,clip.start,clip.end,'Headline',shape));
        preview.push({style:'TitleEmoji',text:icon,x:left,y:mid,size:side,layers,from:0,to:clip.end-clip.start});
       }
       if(!label)return;
       const tags='{\\pos('+x+','+y+')\\fs'+Math.round(size*1.3)+'\\fnTikTok Sans Black\\b0\\fscx89\\fax-0.14\\1c&H'+assColor(ink.base)+'&\\3c&H'+assColor(ink.outline)+'&\\3a&H00&\\bord4\\shad1}';
       emit(2,clip.start,clip.end,'Headline',tags+paint(label).replaceAll('\\b700','\\b0'));
      });
    }else if(clip.titleStyle==='card'){
      const rows=goldLines(hook);
      const size=Math.round(Math.min(62,...rows.map(row=>row.size*.81))*(clip.titleScale??1));
      const center=titleBands(clip)?99:titleY??330;
      const lines=rows.map(row=>row.line).join('\\N');
      emit(2,clip.start,clip.end,'TitleCard','{\\pos(540,'+center+')\\fs'+size+'}'+lines);
    }else{
    const paint=titleAccent(hook,clip.hookAccent);
    for(const [i,{line,y,size}] of goldLines(hook,story).entries()){
      if(story){
       const center=titleBands(clip)?99:titleY??330;
       const pos=center+(y===99?0:i?31:-31);
       const fs=Math.round(Math.min(size,62)*(clip.titleScale??1));
       emit(2,clip.start,clip.end,'Headline','{\\pos(540,'+pos+')\\fs'+fs+'\\fnSegoe UI Semibold\\b0\\1c&HFFFFFF&\\3c&H08080C&\\3a&H00&\\bord4\\shad0}'+line);
       continue;
      }
      const poster=clip.titlePoster===true;
      const style=poster?'\\fnImpact\\i1\\b0\\1c&HFFFFFF&':'\\fnSegoe UI Semibold\\b0\\1c&HFFFFFF&';
      const overlay=!titleBands(clip);
      const pos=overlay?y+(titleY??180)-99:y;
      const fontSize=Math.round(size*(poster ? .84 : 1)*(clip.titleScale??1));
      emit(2,clip.start,clip.end,'Headline','{\\pos(540,'+pos+')\\fs'+fontSize+(overlay?'\\3c&H101018&\\3a&H00&\\bord5\\shad2':'\\bord0\\shad0')+style+'}'+paint(poster?line.toUpperCase():line));
    }
    }
  }else if(hook&&clip.layout==='headline'){
    const wrapped=wrap(hook.split(' '),width-24,68);
    const top=zone.top+Math.round((480-zone.top)/2);
    const key=value=>value.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
    const accents=new Set((clip.hookAccent||'').split(',').map(key).filter(Boolean));
    const lines=wrapped.lines.map(row=>row.map(word=>accents.has(key(word))?
      '{\\1c&H38DEFF&}'+word+'{\\1c}':word).join(' '));
    if(wrapped.size>=32){
      emit(2,clip.start,Math.min(clip.end,clip.start+2.6),'Headline',
        '{\\pos('+x+','+top+')\\fs'+wrapped.size+'}'+lines.join('\\N'));
    }else warnings.add('Maak de openingshook korter voor leesbare tekst.');
  }else if(hook){
    const wrapped=wrap(hook.split(' '),width-62,55);
    if(wrapped.size>=39){
      const w=1080-zone.left-zone.right-20, h=wrapped.lines.length*66+36, r=24;
      const top=clip.layout==='camera'?Math.round(768-h/2):clip.layout==='blur'?Math.min(1190,1920-zone.bottom-h-215):zone.top;
      const drawing='m '+r+' 0 l '+(w-r)+' 0 b '+w+' 0 '+w+' 0 '+w+' '+r+
        ' l '+w+' '+(h-r)+' b '+w+' '+h+' '+w+' '+h+' '+(w-r)+' '+h+
        ' l '+r+' '+h+' b 0 '+h+' 0 '+h+' 0 '+(h-r)+' l 0 '+r+' b 0 0 0 0 '+r+' 0';
      const end=Math.min(clip.end,clip.start+(clip.layout==='camera'?5:2.6));
      emit(1,clip.start,end,'Hook','{\\an7\\pos('+(zone.left+10)+','+top+')\\1c&HFFFFFF&\\p1}'+drawing);
      emit(2,clip.start,end,'Hook','{\\pos('+x+','+(top+Math.floor(h/2))+')\\fs'+wrapped.size+'}'+wrapped.lines.map(row=>row.join(' ')).join('\\N'));
    }else warnings.add('Openingshook te lang voor het veilige tekstgebied.');
  }
  if(!original&&!relevant.length)warnings.add('Geen transcript voor dit fragment.');
  if(clip.editorial?.text&&Number.isFinite(clip.editorial.at)){
   const note=clean(clip.editorial.text).slice(0,52);
   const from=clip.start+Math.max(0,clip.editorial.at);
   const top=clip.layout==='camera'?1410:354;
   if(from<clip.end)emit(4,from,Math.min(clip.end,from+2.85),'TitleCard','{\\pos(520,'+top+')\\fs'+Math.min(48,Math.floor(1350/note.length))+'}'+note);
  }
  const color=/^[\da-f]{6}$/i.test(clip.color)?clip.color.match(/../g).reverse().join(''):'FFFFFF';
  const ass=[
    '[Script Info]','ScriptType: v4.00+','PlayResX: 1080','PlayResY: 1920','WrapStyle: 2','ScaledBorderAndShadow: yes',
    '[V4+ Styles]','Format: '+styleFormat,
    center?'Style: Caption,'+(clip.captionFont||'Arial Black')+',100,&H00'+color+',&H00FFFFFF,&H00000000,&H70000000,-1,-1,0,0,82,100,0,0,1,'+(clip.captionOutline??8)+',4,5,0,0,0,1':'Style: Caption,'+(clip.captionFont||'Arial')+',76,&H00'+color+',&H00FFFFFF,&H00000000,&H70000000,-1,0,0,0,'+(dynamic?100:87)+',100,0,0,1,'+(clip.captionOutline??(dynamic?0:7))+','+(dynamic?0:3)+','+(seam?5:2)+',0,0,0,1',
    'Style: CaptionShadow,'+(clip.captionFont||'Arial')+',76,&H55000000,&H55000000,&H55000000,&HFF000000,-1,0,0,0,100,100,0,0,1,0,0,2,0,0,0,1',
    'Style: TitleCard,Arial,62,&H00101010,&H00101010,&H00FFFFFF,&H00FFFFFF,-1,0,0,0,100,100,0,0,3,14,0,5,0,0,0,1',
    'Style: Headline,Arial,68,&H00FFFFFF,&H00FFFFFF,&H65000000,&H70000000,-1,0,0,0,100,100,0,0,1,2,3,5,0,0,0,1',
    'Style: Hook,Arial,55,&H00101010,&H00000000,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1',
    '[Events]','Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',...dialogue
  ].join('\n');
  return {ass,preview,warnings:[...warnings]};
}

function openingQuestion(captions,start,end){
  const question=captions.find(s=>s.start>=start && s.start<=start+5 && s.end<=end &&
    s.timing!=='estimated' && timedWords(s) && /^[^?!.…]+\?$/u.test(clean(s.text)) && clean(s.text).length<=72);
  return question?clean(question.text):'';
}

function montageCaptions(clip){
 const captions=[];
 let offset=0;
 for(const part of clip.segments){
  const shift=offset-part.start;
  for(const cue of clip.captions){
   if(cue.end<=part.start||cue.start>=part.end)continue;
   if(cue.start>=part.start&&cue.end<=part.end){
    captions.push({...cue,start:cue.start+shift,end:cue.end+shift,
     words:cue.words?.map(word=>({...word,start:word.start+shift,end:word.end+shift}))});
   }else{
    const words=cue.words?.filter(word=>word.start>=part.start&&word.end<=part.end);
    if(words?.length)captions.push({start:words[0].start+shift,end:words.at(-1).end+shift,text:words.map(word=>word.text).join(' '),
     words:words.map(word=>({...word,start:word.start+shift,end:word.end+shift}))});
   }
  }
  offset+=part.end-part.start;
 }
 return captions;
}
// Two-line CLAUGH heading just below the For You tabs on a 1080 x 1920 export.
const tiktokTitleY=300;
const claughCaptions=Object.freeze({captionStyle:'claugh',captionFont:'Arial Black',captionBottom:0,captionSize:100,captionOutline:8,accent:'FFF400',emphasis:true,wordsPerGroup:4});
const api={titleEmoji,claughCaptions,imageEdge,tiktokTitleY,stageTitle,titleInks,titleColor,semanticAccent,titleWords,titleBands,goldTitle,goldLines,montageCaptions,captionsFor,openingQuestion,safeZone,sparseSegment,timedWords,timestampedSegments};
if(typeof module==='object')module.exports=api;
else globalThis.clipverseCaptions=api;
})();
