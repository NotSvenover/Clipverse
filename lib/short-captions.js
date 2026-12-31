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

// Recognition can group several old lines into one new line. A manual edit
// owns its interval, including silence. Retain only complete timed words
// outside those intervals, never splitting or retiming a boundary word.
function regeneratedCaptions(previous,incoming){
  const manual=previous.filter(c=>c.manual).sort((a,b)=>a.start-b.start);
  const result=manual.slice(),uncertain=[];
  const intersects=(a,b)=>a.start<b.end&&b.start<a.end;
  for(const cue of incoming){
    const overlaps=manual.filter(c=>intersects(c,cue));
    if(!overlaps.length){result.push(cue);continue}
    const words=timedWords(cue);
    if(!words||cue.translated||cue.timing==='estimated'||words.some(w=>w.estimated)){
      uncertain.push(cue);
      continue;
    }
    let start=cue.start;
    for(const boundary of [...overlaps,{start:cue.end,end:cue.end}]){
      if(start<boundary.start){
        const part=words.filter(w=>w.start>=start&&w.end<=boundary.start);
        if(part.length){
          const text=part.map(w=>w.text).join(' ').replace(/\s+([,.!?;:])/gu,'$1');
          const fragment={...cue,start:part[0].start,end:part.at(-1).end,text,words:part};
          delete fragment.gapAfter; // relative to the old cue start
          if(part.length!==words.length)delete fragment.sourceSpelling; // original full sentence
          result.push(fragment);
        }
      }
      start=Math.max(start,boundary.end);
    }
  }
  // An untimed line can be safely ignored under a correction, but not if
  // skipping it would leave a previously captioned neighbouring interval empty.
  if(uncertain.length&&previous.some(old=>!old.manual&&uncertain.some(c=>intersects(c,old))&&
      !result.some(c=>intersects(c,old))))
    throw Error('Een nieuwe zin overlapt je correctie en mist betrouwbare woordtijden. Je ondertitels zijn behouden.');
  if(result.length>500)throw Error('Meer dan 500 ondertitels na het samenvoegen. De bestaande tekst is behouden.');
  return result.sort((a,b)=>a.start-b.start);
}

// Match unchanged words in order. Never redistribute a whole cue to fit an
// insertion. Only interpolate within unoccupied time between speech anchors.
function corrected(word,text){
  const next={...word,text};
  if(text!==word.text){delete next.checkText;delete next.cutSound;}
  return next;
}
function rebuildWords(cue,words,text){
  const tokens=text.trim().split(/\s+/u);
  if(words.length>100||tokens.length>100||tokens.some(t=>!t||t.length>200))return null;
  const key=s=>s.normalize('NFC').trim().toLowerCase().replace(/[,.!?;:]+$/u,'');
  const a=words.map(w=>key(w.text)),b=tokens.map(key);
  const match=Array.from({length:a.length+1},()=>new Uint8Array(b.length+1));
  for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--)
    match[i][j]=a[i]===b[j]?1+match[i+1][j+1]:Math.max(match[i+1][j],match[i][j+1]);
  // Prefer positional matches on ties (e.g. correcting "a" to a repeated
  // neighbouring word). A complete rewrite has no reliable anchors.
  if(!match[0][0]&&(tokens.length!==1||words.length!==1))return null;
  if(a.length===b.length&&a.filter((token,i)=>token===b[i]).length===match[0][0])
    return words.map((word,i)=>corrected(word,tokens[i]));
  const result=[];
  let first=0;
  function fill(end,until){
    const count=until-result.length;
    if(!count)return true;
    if(count===end-first){
      for(const word of words.slice(first,end))result.push(corrected(word,tokens[result.length]));
      return true;
    }
    const start=words[first-1]?.end??cue.start,stop=words[end]?.start??cue.end;
    const step=(stop-start)/count;
    if(step<.01)return false;
    for(let k=0;k<count;k++)result.push({text:tokens[result.length],start:start+k*step,
      end:k===count-1?stop:start+(k+1)*step,estimated:true});
    return true;
  }
  for(let i=0,j=0;i<a.length&&j<b.length;){
    if(a[i]===b[j]){
      if(!fill(i,j))return null;
      result.push({...words[i],text:tokens[j++]});
      first=++i;
    }else if(match[i+1][j]>=match[i][j+1])i++;
    else j++;
  }
  return fill(words.length,tokens.length)?result:null;
}

function editCueOption(cue,field,value,index){
  if(field==='checkText'){
    const words=timedWords(cue);
    if(value!==false||!Number.isInteger(index)||words?.[index]?.checkText!==true)return null;
    const updated=words.slice();
    updated[index]={...words[index]};
    delete updated[index].checkText;
    delete updated[index].cutSound;
    return {...cue,words:updated};
  }
  if(field==='speaker'){
    if(index!==undefined||typeof value!=='string'||value.trim().length>48)return null;
    value=value.trim()||undefined;
  }else if(field==='wordsPerGroup'){
    if(index!==undefined||value!==undefined&&(!Number.isInteger(value)||value<1||value>8))return null;
  }else if(field==='breakBefore'){
    if(!Number.isInteger(index)||index<1||typeof value!=='boolean')return null;
    if(!value)value=undefined;
  }else if(field!=='emphasis'||value!==undefined&&typeof value!=='boolean')return null;
  const next={...cue,manual:true};
  if(index!==undefined){
    if(!Number.isInteger(index)||!timedWords(cue)?.[index])return null;
    next.words=cue.words.map((word,i)=>i===index?{...word}:word);
  }
  const target=index===undefined?next:next.words[index];
  if(value===undefined)delete target[field];
  else target[field]=value;
  return next;
}

function editCaption(cue,field,value,index){
  if(!['text','start','end'].includes(field))return editCueOption(cue,field,value,index);
  if(field==='text'&&(typeof value!=='string'||value.length>2000))return null;
  const words=timedWords(cue);
  if(index!==undefined){
    if(!Number.isInteger(index)||!words?.[index])return null;
    if(field==='text'){
      value=value.trim();
      if(!value||value.length>200||/\s/u.test(value))return null;
    }
    const updated=words.map((word,i)=>i===index?{...word,[field]:value}:word);
    const word=updated[index];
    if(field==='text'&&word.text!==words[index].text){delete word.checkText;delete word.cutSound;}
    if(field!=='text'&&(word.estimated||cue.timing==='estimated'))word.estimated=false;
    if(field!=='text'&&(word.start<cue.start||word.end>cue.end||word.start<updated[index-1]?.end||word.end>updated[index+1]?.start))return null;
    const next={...cue,manual:true,words:updated};
    if(field==='text')next.text=updated.map(w=>w.text).join(' ').replace(/\s+([,.!?;:])/gu,'$1');
    return next.text.length<=2000&&timedWords(next)?next:null;
  }
  const next={...cue,[field]:value,manual:true};
  if(field==='start')delete next.gapAfter;
  if(!Number.isFinite(next.start)||!Number.isFinite(next.end)||next.start<0||next.end<=next.start)return null;
  delete next.words;
  if(!words)return next;
  if(field==='text'){
    const rebuilt=rebuildWords(cue,words,value);
    if(rebuilt)next.words=rebuilt;
    else delete next.timing;
  }else{
    const scale=t=>next.start+(t-cue.start)/(cue.end-cue.start)*(next.end-next.start);
    next.words=words.map(w=>({...w,start:Math.max(next.start,scale(w.start)),end:Math.min(next.end,scale(w.end))}));
    if(!timedWords(next))return null;
  }
  return next;
}

function estimateCaption(cue){
  if(timedWords(cue))return null;
  const tokens=cue.text.trim().split(/\s+/u);
  const step=(cue.end-cue.start)/tokens.length;
  if(!Number.isFinite(step)||step<.01||tokens.length>100||tokens.some(w=>!w||w.length>200))return null;
  const words=tokens.map((text,i)=>({text,start:cue.start+i*step,end:i===tokens.length-1?cue.end:cue.start+(i+1)*step}));
  return {...cue,words,timing:'estimated',manual:true};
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

function groups(words,limit=5,center=false,auto=false){
  const result=[];
  let group=[];
  for(const [index,word] of words.entries()){
    if(group.length>=limit || (group.length&&word.breakBefore===true) || (group.length>=(auto?1:2) && punctuation.test(group.at(-1).text)) ||
      (group.length>=(center?1:2)&&word.start-group.at(-1).end>.28)){
      result.push(group);
      group=[];
    }
    group.push(word);
    if(index===words.length-1)result.push(group);
  }
  // A full four-word line can leave the question mark on a word by
  // itself. Balance only across soft wraps, never across a manual break.
  if(auto){
    for(let i=1;i<result.length;i++){
      const left=result[i-1],right=result[i];
      if(right.length!==1||left.length<3||right[0].breakBefore||
       punctuation.test(left.at(-1).text)||right[0].start-left.at(-1).end>.28)continue;
      const split=left.length>=4&&/^(?:how|what|why|where|when|who|which|if|that|my|your|the|a|an)$/i.test(left.at(-2).text)?2:1;
      right.unshift(...left.splice(-split));
    }
    return result;
  }
  const last=result.at(-1);
  const prior=result.at(-2);
  if(last?.length===1 && !last[0].breakBefore && prior?.length>=3 && !punctuation.test(prior.at(-1).text) && last[0].start-prior.at(-1).end<=.28){
    last.unshift(prior.pop());
  }
  return result;
}

function adaptivePhrases(words,limit,width,size){
  const phrases=[];
  let phrase=[];
  for(const word of words){
    const previous=phrase.at(-1);
    if(previous&&(word.breakBefore===true||phrase.length>=limit||punctuation.test(previous.text)||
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

// Conservative bound for Arial, independent of OS font metrics.
const captionUnits=line=>Array.from(line.join(' ')).reduce((sum,c)=>sum+(/[MW@%]/u.test(c)?1.05:/[Iil .,'!]/u.test(c)?.48:.94),0);
function wrap(words,width,maxSize){
  const length=captionUnits;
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
// Measured ASCII advances and hhea line heights in ems on the Windows editor.
// The same metrics drive the ASS layout and preview, including the emoji gap.
const titleFonts={
 'TikTok Sans Black':{height:1.3,widths:vaultWidths},
 'Arial Black':{height:1.41016,widths:[333,333,500,660,667,1000,889,278,389,389,556,660,333,333,333,278,667,667,667,667,667,667,667,667,667,667,333,333,660,660,660,611,740,778,778,778,778,722,667,833,833,389,667,833,667,944,833,833,722,833,778,722,722,833,778,1000,778,778,722,389,278,389,660,500,333,667,667,667,667,667,389,667,667,333,333,667,333,1000,667,667,667,667,444,611,444,667,611,944,667,611,556,389,278,389,660]},
 'Verdana':{height:1.21533,widths:[352,394,459,818,636,1076,727,269,454,454,636,818,364,454,364,454,636,636,636,636,636,636,636,636,636,636,454,454,818,818,818,545,1000,684,686,698,771,632,575,775,751,421,455,693,557,843,748,787,603,787,695,684,616,732,684,989,685,615,685,454,454,454,818,636,636,601,623,521,623,596,352,623,633,274,344,592,274,973,633,607,623,623,427,521,394,633,592,818,592,592,525,635,454,635,818]},
 'Georgia':{height:1.13623,widths:[241,331,412,643,610,817,710,215,375,375,472,643,270,374,270,469,614,430,559,552,565,528,566,502,596,566,313,313,643,643,643,479,929,671,654,642,749,653,599,725,815,390,518,694,604,927,767,744,610,744,702,561,619,756,667,976,710,615,602,375,469,375,643,643,500,504,560,454,574,483,325,509,582,293,292,536,286,881,591,539,571,560,410,432,345,575,497,737,505,492,444,430,375,430,643]}
};
// The subtitle renderer uses bold Windows faces, ASS line-height units
// and 82% horizontal scale. A generic full em per letter makes even
// ordinary words shrink dramatically. Keep the legacy calculation for
// saved projects that predate this option. Nothing here changes timing.
const subtitleFaces={
 'Arial':{height:1.11719,widths:[278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584]},
 'Arial Narrow':{height:1.14746,widths:[228,273,389,456,456,729,592,195,273,273,319,479,228,273,228,228,456,456,456,456,456,456,456,456,456,456,273,273,479,479,479,501,800,592,592,592,592,547,501,638,592,228,456,592,501,683,592,638,547,638,592,547,501,592,547,774,547,547,501,273,228,273,479,456,273,456,501,456,501,456,273,501,501,228,228,456,228,729,501,501,501,501,319,456,273,501,456,638,456,456,410,319,230,319,479]},
 'Arial Black':titleFonts['Arial Black'],
 Verdana:{height:1.21533,widths:[342,402,587,867,711,1272,862,332,543,543,711,867,361,480,361,689,711,711,711,711,711,711,711,711,711,711,402,402,867,867,867,617,964,776,762,724,830,683,650,811,837,546,555,771,637,948,847,850,733,850,782,710,682,812,764,1128,764,737,692,543,689,543,867,711,711,668,699,588,699,664,422,699,712,342,403,671,342,1058,712,687,699,699,497,593,456,712,650,979,669,651,597,711,543,711,867]},
 Georgia:{height:1.13623,widths:[254,376,510,703,641,879,799,269,447,447,482,703,328,379,328,472,701,490,626,625,649,599,648,554,676,648,367,367,703,703,703,548,967,758,757,715,834,721,671,807,913,446,595,817,686,1023,839,820,701,820,797,649,684,833,762,1126,809,732,689,447,472,447,703,703,500,596,646,531,663,572,393,577,680,354,346,632,344,1016,690,636,658,648,520,513,397,677,567,863,588,562,525,500,388,500,703]}
};
function captionMeasure(tokens,name){
 const face=Object.hasOwn(subtitleFaces,name)?subtitleFaces[name]:subtitleFaces['Arial Black'];
 // Round up the widths. A few extra pixels across a line absorb
 // hinting differences between the preview and exported frames.
 const width=text=>Array.from(text).reduce((total,letter)=>{
  const char=/[’‘]/u.test(letter)?"'":letter;
  const advance=face.widths[char.codePointAt(0)-32];
  return total+(advance===undefined?1.12:(advance+1)/1000/face.height);
 },0)*.82;
 const gap=width(' '),lengths=tokens.map(width);
 const total=lengths.reduce((n,value)=>n+value,0)+gap*(tokens.length-1);
 if(tokens.length===1)return {split:1,width:total};
 let prefix=-gap,split=Math.ceil(tokens.length/2),widest=total;
 const middle=split;
 for(let i=1;i<tokens.length;i++){
  prefix+=gap+lengths[i-1];
  const extent=Math.max(prefix,total-prefix-gap);
  if(extent<widest-.001||Math.abs(extent-widest)<=.001&&Math.abs(i-middle)<Math.abs(split-middle)){
   split=i;
   widest=extent;
  }
 }
 return {split,width:widest};
}
function titleFont(name){
 const font=typeof name==='string'&&Object.hasOwn(titleFonts,name)?name:'TikTok Sans Black';
 return {name:font,...titleFonts[font]};
}

const titleIcon=/((?:[💀😭😂]\uFE0F?\s*){1,2})$/u;
function splitTitle(line){
 const suffix=line.match(titleIcon);
 const label=suffix?line.slice(0,suffix.index).trimEnd():line;
 const icons=suffix?.[1].match(/[💀😭😂]/gu)||[];
 const metrics=icons.map((icon,i)=>({icon,scale:icon==='💀'?.96:1.32,gap:i?.12:!label?0:icon==='💀'?.2:.31}));
 return {label,metrics};
}
// Segoe UI Semibold, ASCII advances in 1/1000 em. Keep the title and its artwork on one shared axis.
const storyFace={name:'Segoe UI Semibold',height:1.330078125,widths:[275,304,438,591,555,840,715,258,332,332,434,694,241,402,241,414,555,402,555,555,576,555,558,536,555,558,241,241,694,694,694,444,955,671,604,621,717,518,502,697,735,292,396,611,489,924,767,756,584,756,623,544,552,703,642,966,619,577,587,332,405,332,694,415,289,522,603,470,603,531,345,603,582,261,261,525,261,886,583,597,603,603,370,431,361,583,507,756,501,508,464,332,278,332,694]};
function titleLines(hook,scale,zone,clip){
 const story=clip.titleStyle==='story',target=(story?51:76)*scale;
 const font=story?storyFace:titleFont(clip.titleFont);
 const width=s=>Array.from(s).reduce((n,c)=>n+(font.widths[c.codePointAt(0)-32]??(story&&/[’‘]/u.test(c)?258:1050)),0)*(story?.001:.00089);
 const emojiScale=clip.titleEmojiScale??1,offset=splitTitle(hook).metrics.length?(clip.titleEmojiX??0):0;
 const measure=line=>{
  const {label,metrics}=splitTitle(line);
  return width(label)+metrics.reduce((sum,m)=>sum+m.scale*emojiScale+m.gap,0);
 };
 const padding=10+(clip.titleOutline??4);
 const available=Math.max(300,1080-2*(Math.max(zone.left,zone.right)+padding))-Math.max(0,offset);
 const words=hook.split(' ');
 let lines=[hook],best=Infinity;
 const split=clip.titleManualBreak;
 if(Number.isInteger(split)&&split>0&&split<words.length&&splitTitle(words.slice(split).join(' ')).label){
  lines=[words.slice(0,split).join(' '),words.slice(split).join(' ')];
 }else if(measure(hook)*(story?44*scale:target)>available){
  for(let i=1;i<words.length;i++){
   const a=words.slice(0,i).join(' '),b=words.slice(i).join(' ');
   if(!splitTitle(b).label)continue;
   const score=Math.abs(measure(a)*.875-measure(b))+(story&&/\b(by|with|for|from|van|door|met|voor|in|on)$/i.test(a)?4:0)+(words.length>=5&&i===words.length-1?5:0)+(/\b(the|a|an|de|het|een|to|of)$/i.test(a)?4:0);
   if(score<best){best=score;lines=[a,b]}
  }
 }
 const widest=Math.max(...lines.map(measure));
 const size=Math.floor(Math.min(target,available/widest));
 const edge=Math.ceil((widest*size+Math.max(0,offset))/2)+padding;
 const x=Math.round(Math.max(zone.left+edge,Math.min(clip.titleX??540,1080-zone.right-edge)));
 return {lines,size,x,width,font};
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
// Pick only terms that are actually painted as one token. A price, duration
// or model number can carry the premise on its own. Preserve its punctuation
// and spelling through layout, including apostrophes, hyphens and commas.
const titleKey=w=>w.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
function claughKeywords(text){
 const words=splitTitle(clean(text||'')).label.split(' ').filter(titleKey);
 if(words.length<2||/^here we go[!.]?$/i.test(words.join(' ')))return [];
 const keys=words.map(titleKey);
 const once=i=>keys.indexOf(keys[i])===i&&keys.lastIndexOf(keys[i])===i;
 const budget=words.length<4?1:2;
 const amount=words.findIndex((w,i)=>once(i)&&/[$€£]\s*\d|\d+[,.]?\d*[-‑–]?(?:s|hrs?|hours?|mins?|days?|uur|minuten|dagen|k|m|xl)\b/i.test(w));
 if(amount!==-1)return [words[amount]];
 const count=keys.findIndex((k,i)=>once(i)&&/^(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|twee|drie|vier|vijf)$/.test(k));
 if(count>=0&&/^(?:hours?|days?|rounds?|points?|lives|tries|shots?|goals?|guesses|seconds?|chances?|dollars?|uur|punten|kansen|dagen|seconden)$/.test(keys[count+1])&&once(count+1))
  return words.slice(count,count+budget);
 const skip=/^(?:the|an?|their|my|his|her|he|she|they|we|you|your|our|its?|them|us|him|i|me|mine|im|is|was|were|be|been|am|are|has|had|have|got|can|could|will|would|must|do|does|did|dont|doesnt|cant|how|why|when|who|whos|what|whats|which|where|there|here|at|to|on|by|if|in|of|as|out|up|and|or|for|from|with|vs|about|but|that|this|into|very|really|just|only|even|every|each|first|last|one|again|need|watching|reacting|listening|making|doing|went|going|gonna|says|said|saying|tried|trying|tests?|de|het|een|van|zijn|mijn|hij|zij|je|wij|ik|op|om|met|voor|bij|aan|en|dit|dat|zo|niet|wat|hoe|wie|waar|waarom)$/;
 const useful=keys.map((k,i)=>i).filter(i=>once(i)&&!skip.test(keys[i]));
 if(!useful.length)return [];
 const last=useful.at(-1),first=useful[0];
 if(budget===2){
  // Keep the modifier with the noun, rather than highlighting a connector.
  const pair=useful.find(i=>useful.includes(i+1)&&/^(?:biggest|smallest|wrong|right|last|final|secret|world|chosen|missing|soundproof|extra|christmas|astro|verkeerde|grootste|kleinste)$/.test(keys[i]));
  if(pair!==undefined)return words.slice(pair,pair+2);
  if(first!==last&&(/^\p{Lu}/u.test(words[first])||/^(?:win|score|beat|save|break|miss|lose|hit|guess|pick|buy|cost|leak|find|survive)$/i.test(keys[first])))return [words[first],words[last]];
 }
 return [words[last]];
}
function titleWords(hook,manual,style){
 hook=clean(hook||'');
 const key=titleKey;
 const selected=(manual||'').trim();
 if(style==='vault'){
  if(selected==='-')return new Set();
  const actual=new Set(hook.split(' ').map(key).filter(Boolean));
  const hints=selected.replace(/(\d),(?=\d{3}\b)/g,'$1').split(/[,\s]+/).map(key).filter(k=>actual.has(k));
  // Respect manual selections. A stale selection on a renamed title must
  // not silently disable the automatic CLAUGH accent.
  if(hints.length)return new Set(hints);
  return new Set(claughKeywords(hook).map(key));
 }
 const match=hook.match(/\b(?:weigh in|no way|last second|world record|one more|match point|top (?:\d+|two|three|five|ten)|overtime|checkmate|one chance|last chance|one job|blow it|lock in|pulling out|tree sentinel|chess|laatste kans|schaakmat)\b/i)||
  hook.match(/\b(?:laughing|laughs?|count|road|setting|AI|hairline|haircut|barber|comeback|blink|blinks|clutch|rage|scared|terrified|controller|headshot|champion|nightmare|accident|roast|prank|screaming|betrayal|impossible|insane|crash|boss|million|seconds|record|challenge|pizza|ghost|chips?)\b/i)||
  hook.match(/(?<=^Who[’']s )[A-Z][a-z]{2,15}\b/u);
 return new Set((selected?selected.split(/[,\s]+/):match?match[0].split(' '):[]).map(key).filter(Boolean));
}
// Most frequent colors sampled from the CLAUGH mark, smile and background.
const titlePalette={claugh:'FE7C6A',ice:'63D9FF',red:'FF5058',coral:'FF8075',rose:'E8758A',salmon:'FF9A88',berry:'D95D70',yellow:'FFDF25',mint:'4AFFB2',pink:'FF78CB',orange:'FF923A'};
function titleColor(key='claugh'){
 return Object.hasOwn(titlePalette,key)?titlePalette[key]:titlePalette.ice;
}
function titleInks(key='claugh',clip={}){
 const color=(s,fallback)=>typeof s==='string'&&/^[\da-f]{6}$/i.test(s)?s.toUpperCase():fallback;
 return {accent:color(clip.titleAccentColor,titleColor(key)),
  base:color(clip.titleColor,key==='claugh'?'FEFEFE':'FFFFFF'),outline:key==='claugh'?'040509':'08080C'};
}
const assColor=rgb=>rgb.slice(4)+rgb.slice(2,4)+rgb.slice(0,2);
const titleArt=typeof module==='object'?require('./title-reference').library():globalThis.clipverseTitleArt||{};
function titleEmoji(icon,x,y,size,draw=()=>{},art=titleArt){
 if(icon!=='💀')return art[icon]?[art[icon]]:[];
 const outline='100A09',dark='301B18';
 const layers=[];
 const path=(color,shape,border=0)=>{
  layers.push({color,shape,border});
  draw('{\\an7\\pos('+Math.round(x)+','+Math.round(y-size/2)+')\\shad0\\bord'+border+'\\3c&H'+assColor(outline)+'&\\1c&H'+assColor(color)+'&\\fscx'+size+'\\fscy'+size+'\\p1}'+shape+'{\\p0}');
 };
  path('FFFCF5','m 50 4 b 110 4 106 71 79 74 l 77 88 b 76 98 24 98 23 88 l 21 74 b -6 71 -10 4 50 4',3);
  path(dark,'m 28 39 b 44 36 49 63 29 64 b 13 65 11 42 28 39 m 72 39 b 89 42 87 65 71 64 b 51 63 56 36 72 39 m 50 60 l 57 73 43 73 m 36 96 l 37 81 41 96 m 48 97 l 50 81 52 97 m 59 96 l 63 81 64 96');
 return layers;
}
function titleAccent(hook,manual,style,tint,clip){
 const ink=titleInks(tint,clip);
 const bgr=assColor(ink.accent);
 const reset=style==='vault'?assColor(ink.base):'FFFFFF';
 const key=titleKey;
 const words=titleWords(hook,manual,style);
 const seen=new Set();
 return line=>line.split(' ').map(word=>{
  if(!words.has(key(word)))return word;
  if(style==='vault'&&(seen.has(key(word))||seen.size>=3))return word;
  seen.add(key(word));
  return '{\\b700\\1c&H'+(style==='vault'?bgr:'18E9FF')+'&}'+word+'{\\b0\\1c&H'+reset+'&}';
 }).join(' ');
}
// Explanations use finished time. Keep the two lines together on every
// aspect ratio and derive both the hit area and the ASS anchors from them.
// Portrait guide for timed cards. A composition allowance based on phone
// previews, not a promise about any particular TikTok version. Keep saved
// positions reproducible and apply the new floor to newly created cards.
const contextTop=308;
function contextTopFor(clip){
 const zone=safeZone(clip);
 return (!clip.safeZone||clip.safeZone==='tiktok')&&(!clip.outputRatio||clip.outputRatio==='9:16')
  ?contextTop+(clip.safeInset||0):zone.top;
}
// One finished-clock plan per card, shared by canvas, ASS and overlap checks.
// Times in the plan are centiseconds. Rescale the whole entrance/hold/exit
// together for short cards. The shortest flashes need every readable frame.
function contextTiming(row,total=Infinity){
 const start=Math.round(row.at*100),end=Math.round(Math.min(total,row.at+row.duration)*100);
 const ticks=end-start;
 const scale=ticks>=8&&(row.motion==='smooth'||row.motion==='fade')?Math.min(1,ticks/80):0;
 const travel=row.motion==='smooth'?scale:0;
 // Keep the readable hold and both fade windows. Shorten the path of a
 // single story headline so it settles gently on the picture edge.
 const headline=travel&&row.headline&&!row.label&&row.claughAccent!==undefined;
 const distance=headline ? .75*travel : travel;
 return {from:start/100,to:end/100,ticks,enter:Math.round(30*scale),leave:Math.round(24*scale),
  down:12*distance,up:8*distance,...(headline?{headline:true}:{})};
}
const easeCard=u=>u*u*u*(10+u*(6*u-15));
// Integrate a smoothstep velocity ramp over each outer third. This caps
// peak speed at 1.5 times the average with no acceleration jump at rest.
function easeHeadline(u){
 const t=3*Math.min(u,1-u);
 const value=t<1?t*t*t*(2-t)/4:(2*t-1)/4;
 return u<.5?value:1-value;
}
function contextKey(plan,i){
 const ease=plan.headline?easeHeadline:easeCard;
 const a=i<plan.enter?ease(i/plan.enter):1;
 const b=plan.ticks-i<plan.leave?ease((plan.ticks-i)/plan.leave):1;
 return {dy:Math.round((plan.down*(1-a)-plan.up*(1-b))*1000)/1000,alpha:Math.round(255*a*b)};
}
function contextPose(plan,elapsed){
 // libass samples on integer milliseconds. Both renderers interpolate
 // between the same neighbouring keys, even on 59.94 fps source video.
 const ms=Math.floor((elapsed-plan.from)*1000+1e-6);
 if(ms<0||ms>=plan.ticks*10)return null;
 const i=Math.floor(ms/10),u=ms%10/10;
 if(i>=plan.enter&&i<plan.ticks-plan.leave)return {dy:0,opacity:1};
 const a=contextKey(plan,i),b=contextKey(plan,i+1);
 return {dy:a.dy+(b.dy-a.dy)*u,opacity:(a.alpha+(b.alpha-a.alpha)*u)/255};
}
function contextBox(row,clip,plan=contextTiming(row)){
 const zone=safeZone(clip),font=titleFont('Arial Black');
 const width=s=>Array.from(s).reduce((n,c)=>n+(font.widths[c.codePointAt(0)-32]??1100),0)/1000/font.height;
 const cleanLine=s=>clean(String(s||'')).slice(0,56);
 const top=cleanLine(row.label),main=cleanLine(row.text);
 const media=clip.inputMedia;
 const ar=clip.outputRatio==='original'&&media?.width&&media.height?media.width*(media.sar||1)/media.height:
  ({'4:5':.8,'16:9':16/9,'1:1':1,'4:3':4/3})[clip.outputRatio]||9/16;
 const scale=(9/16)/ar;
 const bound=(v,a,b)=>Math.max(a,Math.min(v,b));
 const left=zone.left+10,right=1080-zone.right-10;
 // At the centre, fit against the narrower side of the safe area.
 // A right-side action rail must never pull a headline to the left.
 // Keep headline width stable during drags. Legacy cards retain their
 // original dimensions and all cards still honour manual coordinates.
 const span=row.headline?2*Math.min(540-left,right-540):right-left;
 const requested=Math.round(36+85*(row.size??.62));
 const size=bound(Math.floor((span-30)/(scale*Math.max(1,width(main),width(top)*.62))),1,requested);
 const ink=titleInks(clip.titleTint,clip);
 const specs=top?[{text:top,size:Math.round(size*.62),color:ink.base,dy:-size*.48}]:[];
 specs.push({text:main,size,color:/^[A-F0-9]{6}$/i.test(row.tint)?row.tint.toUpperCase():ink.accent,dy:top?size*.22:0});
 const w=Math.min(span,Math.ceil(Math.max(...specs.map(r=>width(r.text)*r.size))*scale)+24);
 const h=Math.round(size*(top?1.54:1)+14);
 const x=Math.round(bound(1080*(row.x??.5),left+w/2,right-w/2));
 const recommended=contextTopFor(clip);
 const minimum=row.keepClear===true?recommended:zone.top;
 // Only newly generated, single-line setup cards opt in. Keep y as the
 // fallback for full-frame shots, so a change of layout never rewrites it.
 const follow=row.alignImageEdge===true&&row.headline&&!top&&(!clip.outputRatio||clip.outputRatio==='9:16')&&
  (!clip.frameLayers||clip.frameLayers.layout!==clip.layout)&&!clip.hostCamera;
 const layout=['viral','speaker'].includes(clip.layout)?'blur':clip.layout;
 const edge=follow?imageEdge({...clip,layout,titlePlacement:'overlay',titleManualPosition:false,titleY:undefined}):undefined;
 const y=Math.round(bound(edge??1920*(row.y??.22),minimum+h/2+6+plan.up,1920-zone.bottom-h/2-6-plan.down));
 const lines=specs.map(s=>({text:s.text,size:s.size,color:s.color,x,y:Math.round(y+s.dy),border:Math.max(2,Math.round(s.size*(row.headline ? .085 : .055)))}));
 if(!top&&row.headline&&(Number.isFinite(edge)||row.alignImageEdge===false)){
  // libass centres the Arial Black font box. Measured visible centres sit
  // 3% lower, plus 7% for descenders and 7% for x-height-only lettering.
  const descender=/[gjpqy]/.test(main),ascender=/[A-Z0-9bdfhijklt]/.test(main);
  lines[0].assOffset=Math.round(size*(.03+(descender?.07:0)+(ascender?0:.07)));
 }
 if(row.headline&&row.claughAccent===true){
  // Preserve the original text for sizing and hit testing. Both renderers
  // use the same runs, recomputed after any change to the wording.
  const line=lines.at(-1),selected=new Set(claughKeywords(main));
  const accent=row.tint?line.color:titleColor('claugh');
  line.color='FEFEFE';
  line.runs=[];
  for(const text of main.split(/(\s+)/u)){
   const color=selected.delete(text)?accent:line.color;
   const last=line.runs.at(-1);
   if(last?.color===color)last.text+=text;
   else line.runs.push({text,color});
  }
 }
 return {x:x-w/2,y:y-h/2,w,h,lines,size,nearTabs:y-h/2-plan.up<recommended,...(plan.up?{travel:plan}:{})};
}
function contextBounds(box){
 return {left:box.x,right:box.x+box.w,top:box.y-(box.travel?.up||0),bottom:box.y+box.h+(box.travel?.down||0)};
}
// Only test travel during the shared interval. Two cards can have overlapping
// movement envelopes but pass through a position at quite different times.
function contextOverlapTime(bounds,plan,b,other,start,end){
 if(!b||b.left>=bounds.right||b.right<=bounds.left||b.top>=bounds.bottom||b.bottom<=bounds.top)return null;
 if(!plan&&!other)return start;
 const still={dy:0,alpha:255};
 const key=(motion,i)=>motion?contextKey(motion,i-Math.round(motion.from*100)):still;
 const low=b.top+(other?.up||0)-bounds.bottom+(plan?.down||0);
 const high=b.bottom-(other?.down||0)-bounds.top-(plan?.up||0);
 const holdStart=p=>p?Math.round(p.from*100)+p.enter:-Infinity;
 const holdEnd=p=>p?Math.round(p.to*100)-p.leave:Infinity;
 const hold=Math.max(holdStart(plan),holdStart(other)),exit=Math.min(holdEnd(plan),holdEnd(other));
 // On the hold both cards are still. Skip straight to the next exit.
 for(let i=Math.round(start*100);i<Math.round(end*100);i++){
  const a=key(plan,i),z=key(other,i),delta=a.dy-z.dy;
  if(a.alpha&&z.alpha&&delta>low&&delta<high)return i/100;
  if(i>=hold&&i<exit)i=exit-1;
 }
 return null;
}
function contextWarnings(box,from,to,events){
 if(box.lines.at(-1)?.text==='Jouw tekst')return 'Vervang de voorbeeldtekst in Lagen of zet deze uit.';
 if(box.size<40||box.lines.some(row=>row.size<25))return 'Kleine tekst. Maak de regel korter of vergroot de laag.';
 if(box.nearTabs)return 'De tussentitel rond '+from.toFixed(1)+' s kan onder de TikTok-zoekbalk vallen. Kies ‘Onder de zoekbalk’ bij Lagen.';
 const bounds=contextBounds(box);
 for(const cue of events){
  if(cue.to<=from||cue.from>=to)continue;
  const pos=cue.text?.match(/\\pos\((\d+),(\d+)\)\\fs(\d+)/);
  const height=pos?Number(pos[3])*(cue.text.split('\\N').length*.55)+10:0;
  const b=cue.titleBox||cue.contextBounds||(cue.style==='TitleEmoji'?{top:cue.y-cue.size/2,bottom:cue.y+cue.size/2,left:cue.x,right:cue.x+cue.size}:
   pos?{top:Number(pos[2])-height,bottom:Number(pos[2])+height,left:0,right:1080}:null);
  const overlap=contextOverlapTime(bounds,box.travel,b,cue.travel,Math.max(from,cue.from),Math.min(to,cue.to));
  if(overlap!==null)return 'Tekst kan overlappen rond '+overlap.toFixed(1)+' s. Verschuif de tekstlaag.';
 }
}

function contextLine(line,plan,dialogue,preview,bounds){
 const {from,to,enter,leave,ticks}=plan;
 const anchor=line.y-(line.assOffset||0);
 const pos='\\pos('+line.x+','+anchor+')';
 const body=line.runs?line.runs.map((run,i)=>
  (!i&&run.color===line.color?'':'{\\1c&H'+assColor(run.color)+'&}')+run.text).join(''):line.text;
 const tag=motion=>'{\\an5'+motion+'\\fs'+line.size+'\\bord'+line.border+'\\1c&H'+assColor(line.color)+'&}'+body;
 // Keep one logical preview item per line. No animation sample may count
 // as an extra title, speech event or warning in the editor or preflight.
 preview.push({from,to,style:'Explanation',text:tag(pos),contextBounds:bounds,...(plan.up?{travel:plan}:{})});
 const alpha=v=>'\\alpha&H'+(255-v).toString(16).padStart(2,'0').toUpperCase()+'&';
 for(let i=0;i<ticks;){
  const hold=i>=enter&&i<ticks-leave;
  const j=hold?ticks-leave:i+1;
  let motion=pos;
  if(!hold){
   const a=contextKey(plan,i),b=contextKey(plan,j);
   const y=p=>Number((anchor+p.dy).toFixed(3));
   if(plan.up)motion='\\move('+[line.x,y(a),line.x,y(b),0,10].join(',')+')';
   motion+=alpha(a.alpha);
   if(a.alpha!==b.alpha)motion+='\\t(0,10,'+alpha(b.alpha)+')';
  }
  dialogue.push('Dialogue: 5,'+time(from+i/100)+','+time(from+j/100)+',Explanation,,0,0,0,,'+tag(motion));
  i=j;
 }
}
function titleBounds(preview){
 return preview.filter(c=>c.titleBox||c.style==='TitleEmoji').map(c=>({
  from:c.from,to:c.to,...(c.titleBox||{left:c.x,right:c.x+c.size,top:c.y-c.size/2,bottom:c.y+c.size/2})
 }));
}
function captionBounds(c,clip){
 if(c.style!=='Caption')return;
 const pos=c.text.match(/\\pos\((\d+),(\d+)\)\\fs(\d+)/);
 if(!pos)return;
 const rows=(c.text+(c.reserve??'')).replace(/\{[^}]*\}/g,'').split('\\N');
 const y=Number(pos[2]),h=Number(pos[3])*.55*rows.length+(clip.captionOutline??8);
 const x=Number(pos[1]),w=Math.max(...rows.map(s=>s.length))*Number(pos[3])*.34;
 return {left:x-w,right:x+w,top:y-h,bottom:y+h};
}
function titleChecks(preview,zone,clip,warnings){
 const boxes=titleBounds(preview);
 if(!boxes.length)return;
 if(boxes.some(b=>b.left<zone.left-1||b.right>1081-zone.right||b.top<zone.top||b.bottom>1920-zone.bottom))
  warnings.add('De titel valt buiten de veilige zone. Controleer de positie.');
 // The drag bounds include padding and emoji corners are transparent.
 // Estimate the ink band and the middle half of each face. Touching
 // selection rectangles alone is normal for the default two-line title.
 const labels=preview.filter(c=>c.titleBox);
 if(labels.length===2){
  const first=labels[0].titleBox,outline=clip.titleOutline??4;
  const y=(first.top+first.bottom)/2,half=(first.bottom-first.top-2*outline)*.35+outline;
  if(preview.some(c=>c.style==='TitleEmoji'&&c.text!=='💀'&&
     c.x+c.size*.75>first.left+outline+10&&c.x+c.size*.25<first.right-outline-10&&
     Math.abs(c.y-y)<half+c.size*.45))
   warnings.add('Een emoji kan de bovenste titelregel bedekken. Zet de emoji lager of maak hem kleiner.');
 }
 // A conservative intersection test on the visible lines, including any
 // reserved words. It is not a claim about the precise rasterized pixels.
 if(clip.captionStyle!=='claugh')return;
 for(const c of preview){
  const row=captionBounds(c,clip);
  if(row&&boxes.some(b=>b.from<c.to&&c.from<b.to&&row.right>b.left&&row.left<b.right&&row.bottom>b.top&&row.top<b.bottom)){
   warnings.add('Titel en ondertiteling kunnen overlappen rond '+c.from.toFixed(1)+' s. Controleer dit beeld.');
   return;
  }
 }
}
function imageEdge(clip){
 const info=clip.inputMedia;
 if(clip.titleManualPosition||!['blur','fit'].includes(clip.layout)||
    (clip.preset!=='viral-streamer'&&clip.titleStyle!=='vault')||!info?.width||!info.height||
    clip.outputRatio&&clip.outputRatio!=='9:16'||clip.titlePlacement!=='overlay'||![768,330,300,undefined].includes(clip.titleY))return;
 const aspect=info.width*(info.sar||1)*(clip.shared?.w||1)/info.height/(clip.dialogueContrast&&clip.trimFooter>0&&clip.trimFooter<.2?1-clip.trimFooter:1);
 if(aspect<.85)return;
 return 960-Math.round(540/aspect);
}
// The subtitle pair has one anchor for the entire edit, even when the
// speaker changes. An inactive title must not reserve its old coordinates.
function clockSplit(clip){
 return ['clock-reversal','chat-claim','target-return','retracted-post'].includes(clip.storyEdit?.kind)&&clip.layout==='camera'&&clip.frameLayers?.layout==='camera'&&
  !clip.gameTop&&!clip.hookEnabled&&!clip.captionBottom&&!clip.captionX&&
  !clip.locks?.captions&&!clip.locks?.layout&&clip.frameLayers.origin==='blur';
}
function captionPlacement(clip,insert){
 const plain={automatic:1196};
 if(insert?.web||(clip.cutaway?.id?.startsWith('tenor:')&&!clip.hideCutaway&&clip.layout==='blur'))return {automatic:1310};
 // The editor can still say 'viral' while a changed draft awaits rendering.
 // A split, a new title or a custom composition has its own geometry.
 if(Number.isInteger(clip.soloCaptionY)&&['track','viral'].includes(clip.layout)&&clip.outputRatio==='9:16'&&
    clip.preset==='viral-streamer'&&!clip.trimFooter&&!clip.cutaway&&
    (clip.hookEnabled===false||!clean(clip.hook||'')))return {automatic:clip.soloCaptionY};
 if(clip.layout!=='camera'||(clip.outputRatio&&clip.outputRatio!=='9:16'))return plain;
 const bands=titleBands(clip);
 let below=!!clip.gameTop;
 let seam=bands?(below?1046:874):(below?1152:768);
 const frame=clip.frameLayers;
 if(frame?.layout==='camera'){
  // A floating facecam has no dividing edge. Likewise, keep a fixed neutral
  // position across changes of layout rather than jumping between shots.
  let edge;
  for(const shot of [frame,...(frame.shots||[])]){
   const camera=shot.camera??frame.camera,game=shot.gameplay??frame.gameplay;
   if(shot!==frame&&clockSplit(clip)&&(camera?.hidden||game?.hidden))continue;
   if([camera,game].some(layer=>!layer||layer.hidden||layer.fit||layer.x>90||layer.x+layer.w<990))return plain;
   const lower=camera.y>game.y;
   const [top,bottom]=lower?[game,camera]:[camera,game];
   if(Math.abs(top.y+top.h-bottom.y)>2||!Number.isFinite(bottom.y)||
      (edge!==undefined&&(edge!==bottom.y||below!==lower)))return plain;
   edge=bottom.y;below=lower;
  }
  seam=edge;
 }
 const zone=safeZone(clip);
 const margin=(clip.captionSize??100)+(clip.captionOutline??8)+4;
 if(seam<zone.top+margin||seam>1920-zone.bottom-margin)return plain;
 const game=below?Math.min(724,seam-240):Math.max(1196,seam+240);
 const hasTitle=clip.hookEnabled!==false&&clip.preset!=='original'&&!!clean(clip.hook||'');
 const title=goldTitle(clip)?(clip.titleY??330):768;
 // Includes a two-line title plus outline and the largest caption row.
 const clearance=margin+Math.ceil(110*(clip.titleScale??1));
 const clear=y=>!hasTitle||bands||Math.abs(title-y)>clearance;
 if(!clear(seam))return {automatic:clear(game)?game:(below?1196:724),reserved:true};
 if(!clear(game)||game<zone.top+margin||game>1920-zone.bottom-margin)return {automatic:seam};
 return {automatic:seam,game};
}
// A reply's cue can open well before its first word. Cutting the previous
// line at that cue start can hide a whole word or the rest of the sentence
// after a short interruption. Build display-only turns on the speech clock.
function focusTurns(cues,warnings){
  const result=[];
  for(let i=0;i<cues.length;){
    let end=cues[i].end,j=i+1;
    while(j<cues.length&&cues[j].start<end)end=Math.max(end,cues[j++].end);
    if(j===i+1){result.push(cues[i++]);continue}
    const block=cues.slice(i,j);
    i=j;
    const fixed=c=>c.manual||c.locked||c.locks?.captions||c.timing==='manual'||c.translated||c.cutSound;
    if(block.some(c=>fixed(c)||c.timing==='estimated'||!timedWords(c)||c.words.some(w=>fixed(w)||w.estimated))){
      result.push(...block);
      continue;
    }
    if(block.some((c,k)=>k&&c.start<block[k-1].end-.03))
      warnings.add('Overlappende captiontijdcodes. Controleer het transcript.');
    const entries=block.flatMap(cue=>cue.words.map(word=>({cue,word}))).sort((a,b)=>a.word.start-b.word.start);
    let owner,turn;
    for(const [k,{cue,word}] of entries.entries()){
      const start=Math.max(word.start,cue.start);
      const end=Math.min(word.end,cue.end,entries[k+1]?.word.start??Infinity);
      // Simultaneous onsets have one display slot. The incoming voice
      // takes it. Retain the complete original words in the editor.
      if(end<=start)continue;
      if(owner!==cue){
        owner=cue;
        // Keep the first cue's white lead-in. Later turns must wait for
        // their own speech, even if the ASR rows overlap.
        turn={...cue,start:turn?start:cue.start,text:'',words:[]};
        result.push(turn);
      }
      turn.words.push({...word,start,end});
      turn.text+=(turn.text?' ':'')+word.text;
      turn.end=end;
    }
  }
  return result;
}

function captionsFor(clip,insert,art=titleArt){
  if(clip.hideCaptions)clip={...clip,captions:[]};
  const zone=safeZone(clip);
  const wide=clip.outputRatio&&clip.outputRatio!=='9:16'&&clip.outputRatio!=='original';
  const width=1080-zone.left-zone.right-48;
  const center=clip.captionStyle==='claugh';
  // A saved edit without a mode keeps its original progressive reveal.
  const focus=center&&clip.captionFlow==='focus';
  const position=center?captionPlacement(clip,insert):null;
  const dynamic=!center&&clip.captionProfile==='dynamic';
  const size=Math.round((wide?1.45:1)*(clip.captionSize??(clip.captionStyle==='minimal'?50:76)));
  const accent=/^[0-9a-f]{6}$/i.test(clip.accent)?clip.accent.match(/../g).reverse().join(''):center?'00F4FF':dynamic?'38DEFF':'4CCCDF';
  const seam=!center&&(goldTitle(clip)||clip.gameTop||clip.preset==='viral-streamer')&&clip.layout==='camera'&&!clip.captionBottom;
  const x=seam?540:Math.round((1080+zone.left-zone.right)/2);
  const bottom=Math.min(clip.layout==='headline'?780:1920,Math.max(zone.bottom,clip.captionBottom||0));
  const y=seam?(clip.gameTop?(titleBands(clip)?1046:1152):(titleBands(clip)?874:1350)):
    Math.max(clip.captionBottom?zone.top+size*2+(clip.captionOutline??7):0,1920-bottom);
  const dialogue=[],preview=[],warnings=new Set();
  let widestCaption=0;
  const elapsed=t=>time(t-clip.start);
  const emit=(layer,from,to,style,text,reserve='')=>{
    if(elapsed(from)===elapsed(to))return;
    // Invisible suffix reserves exactly the final line widths in libass.
    const suffix=reserve?'{\\alpha&HFF&}'+reserve:'';
    dialogue.push('Dialogue: '+[dynamic&&style==='Caption'?1:layer,elapsed(from),elapsed(to),style,'',0,0,0,'',text+suffix].join(','));
    if(style==='Caption'&&dynamic){
      const shadow=text.replace(/\\pos\((\d+),(\d+)\)/,(_,x,y)=>'\\pos('+x+','+(+y+4)+')\\blur4')
        .replace(/\{\\1c[^}]*\}/g,'');
      dialogue.push('Dialogue: '+[0,elapsed(from),elapsed(to),'CaptionShadow','',0,0,0,'',shadow].join(','));
    }
    if(layer!==1&&layer!==3)preview.push({from:Math.round((from-clip.start)*100)/100,to:Math.round((to-clip.start)*100)/100,style,text,...(reserve?{reserve}:{})});
  };
  const original=clip.preset==='original'&&clip.layout!=='headline';
  const selected=original?[]:clip.captions.filter(s=>s.end>clip.start&&s.start<clip.end).sort((a,b)=>a.start-b.start);
  const relevant=focus?focusTurns(selected,warnings):selected;
  const counts=new Map();
  for(const segment of relevant){
    const key=normalized(segment.text).toLowerCase();
    counts.set(key,(counts.get(key)||0)+1);
  }
  relevant.forEach((segment,index)=>{
    // Per-cue position is on the source clock. ASS and the editor use the
    // same anchor. A centred style needs one line of headroom either side.
    const pad=(clip.captionOutline??8)+12;
    const cueY=segment.position==='top'?zone.top+pad+size*(center||seam?1:2):
      segment.position==='bottom'?1920-zone.bottom-pad-(center||seam?size:0):undefined;
    const from=Math.max(segment.start,clip.start);
    const to=Math.min(segment.end,clip.end,relevant[index+1]?.start??Infinity);
    if(to<Math.min(segment.end,clip.end)-.03)warnings.add('Overlappende captiontijdcodes. Controleer het transcript.');
    if(to<=from)return;
    let words=timedWords(segment);
    if(!words&&(segment.loopAdjusted||segment.timing==='estimated')&&!segment.manual&&clip.preset==='viral-streamer'&&!sparseSegment(segment)){
      const tokens=clean(segment.text).split(' ').filter(Boolean);
      const step=(segment.end-segment.start)/tokens.length;
      words=tokens.map((text,i)=>({text,start:segment.start+i*step,end:segment.start+(i+1)*step}));
      if(focus)words.forEach(w=>{w.estimated=true});
      warnings.add('Geen woordtijden beschikbaar. Controleer de geschatte timing.');
    }
    if(words&&!focus&&(segment.timing==='estimated'||words.some(w=>w.estimated===true)))warnings.add('Woordmarkering volgt geschatte tijden binnen het transcriptsegment.');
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
    let visible=words?.filter(word=>word.start>=from-.015&&word.end<=to+.015);
    if(words&&visible.length!==words.length)warnings.add('Woordtijdcodes raken een clipgrens of overlappen een volgend segment.');
    if(focus&&visible)visible=visible.map((word,i)=>i&&(word.speaker??segment.speaker)!==(visible[i-1].speaker??segment.speaker)?
      {...word,breakBefore:true}:word);
    // Preserve the actual transcript in the editor. Only the focused CLAUGH
    // renderer uses a white pause sign until the user corrects or confirms.
    const tails=new Map();
    if(focus&&visible?.some(w=>w.cutSound===true&&w.checkText===true)){
      warnings.add('Geluid onderbroken. In plaats van het onzekere stukje zie je … Controleer de woorden bij Ondertiteling.');
      const shown=[];
      for(const w of visible){
        if(w.cutSound!==true||w.checkText!==true){shown.push(w);continue}
        // Glue punctuation to speech instead of reserving a line of its own.
        // Leave the spoken end and all subsequent highlight clocks alone.
        const prev=shown.at(-1);
        if(!prev||w.breakBefore||w.start-prev.end>.28)continue;
        const phraseEnd={...prev,text:prev.text+'…'};
        tails.set(phraseEnd,w.end);
        shown[shown.length-1]=phraseEnd;
      }
      visible=shown;
    }
    const limit=Number.isInteger(segment.wordsPerGroup)&&segment.wordsPerGroup>=1&&segment.wordsPerGroup<=8?
      segment.wordsPerGroup:clip.wordsPerGroup||5;
    const emphasis=typeof segment.emphasis==='boolean'?segment.emphasis:clip.emphasis;
    const highlight=word=>typeof word?.emphasis==='boolean'?word.emphasis:emphasis;
    let phrases=words?groups(visible,limit,center,center&&!segment.manual):[[{text:segment.text,start:from,end:to}]];
    if(dynamic&&(words||!segment.manual)){
      const tokens=clean(segment.text).split(' ').filter(Boolean);
      const step=(segment.end-segment.start)/Math.max(1,tokens.length);
      const timings=words?visible:tokens.map((text,i)=>({text,start:segment.start+i*step,end:segment.start+(i+1)*step}));
      phrases=adaptivePhrases(timings,limit,width,size);
    }
    for(const [phraseIndex,phrase] of phrases.entries()){
      const tokens=seam?(words?phrase.map(word=>clean(word.text)):clean(phrase[0].text).split(' ')):dynamic?phrase.map(word=>clean(word.text)):words?phrase.map(word=>clean(word.text).toLocaleUpperCase()):clean(phrase[0].text).toLocaleUpperCase().split(' ');
      if(!tokens.some(Boolean))continue;
      const measured=center&&clip.captionFit===true;
      const wrapped=measured?null:wrap(tokens,seam?920:width,size);
      if(!dynamic&&(!measured&&wrapped.size<38 || (!words && tokens.length>16))){
        warnings.add('Te lang transcriptsegment voor twee leesbare regels. Splits en time het in de editor.');
        continue;
      }
      const begin=Math.max(from,phrase[0].start),end=Math.min(to,tails.get(phrase.at(-1))??phrase.at(-1).end);
      if(end<=begin)continue;

      if(center){
        // Use the entire group to size both lines once, for both modes.
        const fit=measured?captionMeasure(tokens,clip.captionFont):null;
        let split=fit?.split??Math.ceil(tokens.length/2);
        const longestRow=i=>Math.max(tokens.slice(0,i).join(' ').length,tokens.slice(i).join(' ').length);
        if(!fit)for(let i=1;i<tokens.length;i++)if(longestRow(i)<longestRow(split)-2)split=i;
        const rows=tokens.length===1?[tokens]:[tokens.slice(0,split),tokens.slice(split)];
        const available=1080-2*Math.max(zone.left,zone.right)-2*(clip.captionOutline??8)-12;
        const font=fit?Math.min(size,Math.floor(available/fit.width)):Math.min(size,...rows.map(row=>wrap([row.join(' ')],available/.82,size).size));
        if(font<38){
          warnings.add('Splits de ondertitel om binnen de veilige zone te blijven.');
          continue;
        }
        if(clip.captionX)widestCaption=Math.max(widestCaption,fit?fit.width*font:Math.max(...rows.map(row=>captionUnits(row)*font*.82)));
        let anchor=clip.captionBottom?1920-bottom:position.automatic;
        if(clockSplit(clip)){
          // The editor previews montage cues against source-clock shots.
          // Export has already remapped both to the same clock.
          const at=typeof clip.previewSourceAt==='function'?clip.previewSourceAt(begin):begin;
          const shot=clip.frameLayers.shots?.find(s=>s.start<=at&&at<s.end);
          if(clip.storyEdit.kind==='retracted-post'){
            // The profile expands on the reveal. Reuse exactly the same
            // seam and safe-zone checks for this shot in preview and export.
            const frame={...clip.frameLayers,...shot,shots:[]};
            anchor=captionPlacement({...clip,frameLayers:frame},insert).automatic;
          }
          if(shot?.gameplay?.hidden&&shot.camera&&!shot.camera.hidden&&shot.camera.y+shot.camera.h>=1500)
            // Social reaction crops leave headroom above the host. A
            // missing panel here means the old seam crosses their face.
            anchor=clip.storyEdit.kind==='clock-reversal'?1360:540;
        }
        if(cueY!==undefined)anchor=cueY;
        const margin=size+(clip.captionOutline??8)+4;
        const cy=Math.round(Math.max(zone.top+margin,Math.min(anchor,1920-zone.bottom-margin)));
        const full=rows.map(row=>row.join(' ')).join('\\N');
        const reveal=(count,a,b,active)=>{
          if(b<=a)return;
          const visible=rows.map((row,i)=>row.slice(0,Math.max(0,count-i*split))).filter(row=>row.length);
          const reserve=full.slice(visible.map(row=>row.join(' ')).join('\\N').length);
          const lines=visible.map((row,i)=>row.map((text,j)=>i*split+j===active&&highlight(phrase[active])?
            '{\\1c&H'+accent+'&}'+(tails.has(phrase[active])?text.slice(0,-1)+'{\\1c}…':text+'{\\1c}'):text).join(' '));
          emit(0,a,b,'Caption','{\\pos(540,'+cy+')\\fs'+font+'\\blur0.7}'+lines.join('\\N'),reserve);
        };
        // A clipped final syllable may otherwise flash for a single frame.
        // Borrow only unused silence and never move the next word earlier.
        const last=phrase.at(-1);
        const readUntil=words&&segment.timing==='aligned'&&!segment.manual&&!last.estimated?
          Math.max(end,Math.min(end+.22,last.start+.34,phrases[phraseIndex+1]?.[0]?.start??Infinity,
           relevant[index+1]?.start??Infinity,clip.end)):end;
        if(focus){
          // ASS uses centiseconds. Keep only complete ticks inside a spoken
          // word so neither renderer colours a pause at either boundary.
          const onset=t=>clip.start+Math.ceil((t-clip.start)*100-1e-7)/100;
          const offset=t=>clip.start+Math.floor((t-clip.start)*100+1e-7)/100;
          // A short answer can begin a new ASR row including leading silence.
          // Keep the words off screen until the reply actually starts.
          const previous=relevant[index-1];
          const reply=!segment.manual&&words&&(phrase[0].estimated||previous&&(
           segment.speaker!==previous.speaker||clip.preset==='viral-streamer'&&
           clip.wideBackdrop==='ink'&&/[?]["”’']?$/.test(previous.text.trim())));
          let cursor=phraseIndex===0&&!reply?Math.max(from,begin-.08):begin;
          if(words)for(const [i,word] of phrase.entries()){
            const measured=word.estimated!==true&&(segment.timing!=='estimated'||word.estimated===false&&segment.manual);
            if(!measured){
              warnings.add('Geen zekere woordtijd. Deze woorden blijven wit tot je de timing controleert.');
              continue;
            }
            // A reliable time can still belong to an uncertain spelling.
            // Keep the entire group and its line breaks while leaving this
            // interval unaccented. Never edit the original word or its time.
            if(clip.captionCheckText===true&&word.checkText===true){
              warnings.add('Twijfelwoorden blijven wit. Controleer de spelling bij Ondertiteling.');
              continue;
            }
            const a=onset(Math.max(cursor,begin,word.start));
            const b=offset(Math.min(end,word.end,phrase[i+1]?.start??end));
            if(b<=a)continue;
            reveal(tokens.length,cursor,a);
            reveal(tokens.length,a,b,i);
            cursor=b;
          }
          reveal(tokens.length,cursor,readUntil);
          continue;
        }
        if(words)phrase.forEach((word,i)=>{
          const stop=phrase[i+1]?Math.min(end,phrase[i+1].start):readUntil;
          const spokenEnd=Math.min(stop,word.end);
          reveal(i+1,Math.max(begin,word.start),spokenEnd,i);
          reveal(i+1,spokenEnd,stop);
        });
        else reveal(tokens.length,begin,end);
        continue;
      }
      if(clip.captionX)widestCaption=Math.max(widestCaption,...wrapped.lines.map(row=>captionUnits(row)*wrapped.size*(dynamic?1:.87)));
      const base='{\\pos('+x+','+(cueY??y)+')\\fs'+wrapped.size+'}';
      const pop=clip.reducedMotion?'':dynamic?'{\\fscx98\\fscy98\\t(0,120,\\fscx100\\fscy100)}':
        end-begin>.45 && clip.captionStyle!=='minimal'?'{\\fscx83\\fscy96\\t(0,120,\\fscx87\\fscy100)}':'';
      const line=wrapped.lines.map(row=>row.join(' ')).join('\\N');
      // Build the phrase as it is spoken. Never show the next word in advance.
      if(clip.preset==='viral-streamer'&&words){
        for(const [active,word] of phrase.entries()){
          const a=Math.max(begin,word.start);
          const b=Math.min(end,phrase[active+1]?.start??end,word.end+.2);
          if(b<=a)continue;
          let index=0;
          const spoken=wrapped.lines.map(row=>row.flatMap(value=>{
            const i=index++;
            if(i>active)return [];
            return [i===active&&highlight(word)?'{\\1c&H'+accent+'&}'+value+'{\\1c}':value];
          }).join(' ')).filter(Boolean).join('\\N');
          emit(0,a,b,'Caption',base+(active===0?pop:'')+spoken);
        }
        continue;
      }
      if(!words||!phrase.some(highlight)){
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
        const highlighted=wrapped.lines.map(row=>row.map(value=>token++===active&&highlight(word)?'{\\1c&H'+accent+'&}'+value+'{\\1c}':value).join(' ')).join('\\N');
        emit(0,a,b,'Caption',base+((dynamic||active===0)?pop:'')+highlighted);
        cursor=b;
      }
      emit(0,cursor,end,'Caption',base+line);
    }
  });
  // Use one anchor for every reveal, phrase and shadow. Reserving the
  // longest row prevents a manual drag from introducing lateral jumps.
  if(Number.isFinite(clip.captionX)&&clip.captionX>0&&widestCaption){
    const pad=Math.min(Math.floor((1080-zone.left-zone.right)/2),Math.ceil(widestCaption/2)+(clip.captionOutline??8)+6);
    const anchor=Math.round(Math.max(zone.left+pad,Math.min(clip.captionX,1080-zone.right-pad)));
    const place=text=>text.replace(/\\pos\(\d+,/,'\\pos('+anchor+',');
    for(let i=0;i<dialogue.length;i++)dialogue[i]=place(dialogue[i]);
    for(const cue of preview)cue.text=place(cue.text);
  }
  const titleWarnings=new Set();
  const hook=original||clip.hookEnabled===false?'':clean(clip.hook||'');
  if(hook&&goldTitle(clip)){
    const story=clip.titleStyle==='story';
    const edge=imageEdge(clip);
    const titleY=edge??(!clip.titleManualPosition&&clip.titleY===768&&clip.layout!=='camera'&&clip.preset==='viral-streamer'?330:clip.titleY);
    const from=Math.round(Math.max(0,clip.titleStart??0)*100)/100;
    const to=Math.round(Math.min(clip.end-clip.start,clip.titleEnd??Infinity)*100)/100;
    if((story||clip.titleStyle==='vault')&&to<=from)titleWarnings.add('De titel valt buiten de montage. Controleer de titeltijden.');
    if(story||clip.titleStyle==='vault'){
      const parts=splitTitle(hook);
      if(/[💀😭😂]/u.test(parts.label)){
       titleWarnings.add('Plaats maximaal twee emoji achteraan. Andere emoji in de titel blijven buiten beeld.');
       parts.label=parts.label.replace(/[💀😭😂]\uFE0F?/gu,'').replace(/\s+/g,' ').trim();
      }
      const icons=parts.metrics.filter(({icon})=>{
       if(icon==='💀'||art[icon])return true;
       titleWarnings.add('Emoji '+icon+' ontbreekt. Herstel het lokale titelbestand of verwijder de emoji.');
       return false;
      });
      const {lines,size,x:anchor,width,font}=titleLines([parts.label,icons.map(m=>m.icon).join('')].filter(Boolean).join(' '),clip.titleScale??1,zone,clip);
      let center=stageTitle(clip)?(clip.titleY??348):titleBands(clip)?99:titleY??330;
      const ink=titleInks(clip.titleTint,clip);
      const paint=titleAccent(hook,clip.hookAccent,'vault',clip.titleTint,clip);
      const outline=Number.isFinite(clip.titleOutline)?Math.min(12,Math.max(0,clip.titleOutline)):4;
      if(size<36)titleWarnings.add('De titel is erg klein. Kort de tekst in of verplaats de regelafbreking.');
      const rows=lines.map(line=>{
       const {label,metrics}=splitTitle(line);
       const boxes=metrics.map((m,j)=>({...m,side:Math.round(size*m.scale*(clip.titleEmojiScale??1)),
        space:Math.max(label?3:0,Math.round(size*m.gap)+(j?0:clip.titleEmojiX??0))}));
       const total=boxes.reduce((sum,m)=>sum+m.side+m.space,0);
       const x=anchor-Math.round(total/2);
       return {label,boxes,x,left:Math.round(x+width(label)*size/2),total};
      });
      // Preserve the usual row spacing unless a descender falls over the pair.
      let rowStep=story?2*Math.round(size*(clip.layout==='camera'?31:33)/51):size*1.17;
      const [upper,lower]=rows;
      if(lower?.boxes.length===2&&!titleBands(clip)){
       let edge=upper.x-width(upper.label)*size/2;
       const start=lower.left+lower.boxes[0].space,end=lower.left+lower.total;
       for(const letter of upper.label){
        const left=edge;
        edge+=width(letter)*size;
        if(/[gjpqy]/.test(letter)&&edge>start&&left<end){rowStep=Math.ceil(size*1.3)+outline;break}
       }
      }
      // Keep ink on the image boundary, not the gap between two lines.
      // Saved titles without the new backdrop and hand-set anchors keep
      // their coordinates. Never push a second line into the top controls.
      if(!story&&edge!==undefined&&clip.wideBackdrop==='ink'&&rows.length===2){
       const above=Math.max(size*.58+outline,...upper.boxes.map(b=>b.side/2-(clip.titleEmojiY??0)));
       if(edge-rowStep-above>=contextTopFor(clip))center=Math.round(edge-rowStep/2);
      }
      rows.forEach(({label,boxes,x,left},i)=>{
       if(to<=from)return;
       const y=Math.round(center+(i-(rows.length-1)/2)*rowStep);
       for(const {icon,side,space} of boxes){
        left+=space;
        const mid=Math.max(Math.ceil(side/2),Math.min(1920-Math.ceil(side/2),y+(clip.titleEmojiY??0)));
        const layers=titleEmoji(icon,left,mid,side,shape=>emit(3,clip.start+from,clip.start+to,'Headline',shape),art);
        preview.push({style:'TitleEmoji',text:icon,x:left,y:mid,size:side,layers,from,to});
        left+=side;
       }
       if(!label)return;
       const tags=story?'{\\pos('+x+','+y+')\\fs'+Math.round(size*font.height)+'\\fnSegoe UI Semibold\\b0\\1c&HFFFFFF&\\3c&H08080C&\\3a&H00&\\bord4\\shad0}':
        '{\\pos('+x+','+y+')\\fs'+Math.round(size*font.height)+'\\fn'+font.name+'\\b0\\fscx89\\fax-0.14\\1c&H'+assColor(ink.base)+'&\\3c&H'+assColor(ink.outline)+'&\\3a&H00&\\bord'+outline+'\\shad1}';
       emit(2,clip.start+from,clip.start+to,'Headline',tags+(story?label:paint(label).replaceAll('\\b700','\\b0')));
       const half=Math.ceil(width(label)*size/2+outline+10);
       preview.at(-1).titleBox={x:anchor,y:center,left:x-half,right:x+half,
        top:y-size*.58-outline,bottom:y+size*.58+outline};
      });
      titleChecks(preview,zone,clip,titleWarnings);
      for(const warning of titleWarnings)warnings.add(warning);
    }else if(clip.titleStyle==='card'){
      const rows=goldLines(hook);
      const size=Math.round(Math.min(62,...rows.map(row=>row.size*.81))*(clip.titleScale??1));
      const center=titleBands(clip)?99:titleY??330;
      const lines=rows.map(row=>row.line).join('\\N');
      emit(2,clip.start,clip.end,'TitleCard','{\\pos(540,'+center+')\\fs'+size+'}'+lines);
    }else{
    const paint=titleAccent(hook,clip.hookAccent);
    for(const {line,y,size} of goldLines(hook)){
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
  if(!original&&!clip.hideCaptions&&!relevant.length)warnings.add('Geen transcript voor dit fragment.');
  if(clip.editorial?.text&&Number.isFinite(clip.editorial.at)){
   const note=clean(clip.editorial.text).slice(0,52);
   const from=clip.start+Math.max(0,clip.editorial.at);
   const top=clip.layout==='camera'?1410:354;
   if(from<clip.end)emit(4,from,Math.min(clip.end,from+2.85),'TitleCard','{\\pos(520,'+top+')\\fs'+Math.min(48,Math.floor(1350/note.length))+'}'+note);
  }
  for(const row of clip.layers||[]){
   if(row.kind!=='text'||row.enabled===false||!row.text?.trim())continue;
   const plan=contextTiming(row,clip.end-clip.start),{from,to}=plan;
   if(to<=from)continue;
   const box=contextBox(row,clip,plan);
   const warning=contextWarnings(box,from,to,preview);
   if(warning){warnings.add(warning);titleWarnings.add(warning)}
   const bounds=contextBounds(box);
   for(const line of box.lines)contextLine(line,plan,dialogue,preview,bounds);
  }
  const color=/^[\da-f]{6}$/i.test(clip.color)?clip.color.match(/../g).reverse().join(''):'FFFFFF';
  const ass=[
    '[Script Info]','ScriptType: v4.00+','PlayResX: 1080','PlayResY: 1920','WrapStyle: 2','ScaledBorderAndShadow: yes',
    '[V4+ Styles]','Format: '+styleFormat,
    center?'Style: Caption,'+(clip.captionFont||'Arial Black')+',100,&H00'+color+',&H00FFFFFF,&H00000000,&H70000000,-1,0,0,0,82,100,0,0,1,'+(clip.captionOutline??8)+',4,5,0,0,0,1':'Style: Caption,'+(clip.captionFont||'Arial')+',76,&H00'+color+',&H00FFFFFF,&H00000000,&H70000000,-1,0,0,0,'+(dynamic?100:87)+',100,0,0,1,'+(clip.captionOutline??(dynamic?0:7))+','+(dynamic?0:3)+','+(seam?5:2)+',0,0,0,1',
    'Style: CaptionShadow,'+(clip.captionFont||'Arial')+',76,&H55000000,&H55000000,&H55000000,&HFF000000,-1,0,0,0,100,100,0,0,1,0,0,2,0,0,0,1',
    'Style: Explanation,Arial Black,90,&H00FFFFFF,&H00FFFFFF,&H00090504,&H60000000,-1,0,0,0,100,100,0,0,1,5,0,5,0,0,0,1',
    'Style: TitleCard,Arial,62,&H00101010,&H00101010,&H00FFFFFF,&H00FFFFFF,-1,0,0,0,100,100,0,0,3,14,0,5,0,0,0,1',
    'Style: Headline,Arial,68,&H00FFFFFF,&H00FFFFFF,&H65000000,&H70000000,-1,0,0,0,100,100,0,0,1,2,3,5,0,0,0,1',
    'Style: Hook,Arial,55,&H00101010,&H00000000,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1',
    '[Events]','Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',...dialogue
  ].join('\n');
  return {ass,preview,warnings:[...warnings],titleWarnings:[...titleWarnings]};
}

// The first ASR cue can start before the chosen frame. Name a draft
// only from retained speech in playback order, never from that discarded lead.
function draftName(captions,candidate,fallback){
 const {start,end}=candidate;
 const segments=candidate.segments?.length?candidate.segments:[{start,end}];
 const usable=captions.filter(c=>c.text&&!c.laugh&&!c.sensitive&&!c.privacyReview&&!c.blocked&&
  (segments.some(p=>c.start>=p.start&&c.end<=p.end)||timedWords(c)&&!c.words.some(w=>w.estimated)));
 const rows=montageCaptions({segments,captions:usable});
 const first=rows.findIndex(c=>clean(c.text).length>=8);
 if(first<0)return fallback;
 let line=clean(rows[first].text);
 // Complete a broken recogniser cue only when the next part is adjacent.
 for(let i=first+1;segments.length===1&&i<=first+2&&rows[i]&&!/[.!?]$/.test(line);i++){
  const a=rows[i-1],b=rows[i],next=clean(b.text);
  if(a.chapterEnd||b.chapterStart||b.start-a.end>.35||b.start<a.end-.001||
     a.speaker!=null&&b.speaker!=null&&a.speaker!==b.speaker||line.length+1+next.length>90)break;
  line+=' '+next;
 }
 return line.slice(0,90);
}
function openingQuestion(captions,start,end){
  const question=captions.find(s=>s.start>=start && s.start<=start+5 && s.end<=end &&
    s.timing!=='estimated' && timedWords(s) && !s.words.some(w=>w.estimated===true) && /^[^?!.…]+\?$/u.test(clean(s.text)) && clean(s.text).length<=72);
  return question?clean(question.text):'';
}

// Select against source time, then move each retained word to its final
// playback time once. Preview, titles and export share the same rounding.
function montageCaptions(clip,speed=1){
 const captions=[];
 const order=typeof module==='object'?require('../public/cut-order'):globalThis.cvCut;
 let offset=0;
 for(const part of order.runs(clip.segments)){
  const shift=offset-part.start;
  const place=w=>({...w,start:(w.start+shift)/speed,end:(w.end+shift)/speed});
  for(const cue of clip.captions){
   if(cue.end<=part.start||cue.start>=part.end)continue;
   if(cue.start>=part.start&&cue.end<=part.end){
    const row=place(cue);
    row.words=cue.words?.map(place);
    captions.push(row);
   }else{
    const words=cue.words?.filter(w=>w.start>=part.start&&w.end<=part.end).map(place);
    if(words?.length)captions.push({...cue,start:words[0].start,end:words.at(-1).end,words,text:words.map(w=>w.text).join(' ')});
   }
  }
  offset+=part.end-part.start;
 }
 return captions;
}
// Retain the old anchor for saved work and presets. Only the explicit button
// measures the current rows, outline and artwork against the phone guide.
const tiktokTitleY=300;
function titleBelowTabsY(clip,events=[],art=titleArt){
 const fallback=Math.max(tiktokTitleY,safeZone(clip).top+100);
 if(!['vault','story'].includes(clip.titleStyle)||!goldTitle(clip))return fallback;
 const anchor=540;
 const {preview}=captionsFor({...clip,titlePlacement:'overlay',titleManualPosition:true,titleY:anchor,
  start:0,end:1,titleStart:0,titleEnd:null,hideCaptions:true,layers:[],editorial:null},null,art);
 const boxes=titleBounds(preview);
 if(!boxes.length)return fallback;
 const above=anchor-Math.min(...boxes.map(b=>b.top)),below=Math.max(...boxes.map(b=>b.bottom))-anchor;
 const first=Math.max(fallback,Math.ceil(contextTopFor(clip)+6+above));
 const occupied=[];
 for(const c of events){
  if(c.to<=(clip.titleStart??0)||c.from>=(clip.titleEnd??Infinity))continue;
  const row=c.contextBounds||captionBounds(c,clip);
  if(row&&boxes.some(b=>row.right>b.left&&row.left<b.right))occupied.push(row);
 }
 let y=first;
 for(const row of occupied.sort((a,b)=>a.top-b.top)){
  if(y+below+6<=row.top)break;
  y=Math.max(y,Math.ceil(row.bottom+6+above));
 }
 // If there is no free slot, keep the guide position and the existing
 // collision warning instead of pushing the title beyond the editor range.
 return y<=1100&&y+below<=1920-safeZone(clip).bottom?y:first;
}
const claughCaptions=Object.freeze({captionStyle:'claugh',captionFlow:'focus',captionFit:true,captionCheckText:true,color:'FFFFFF',captionFont:'Arial Black',captionBottom:0,captionSize:100,captionOutline:8,accent:'FFF400',emphasis:true,wordsPerGroup:4});
// A spelling check must stay inside one retained slice, even in a reordered
// montage. Never seek into a removed interval or silently jump to a new line.
function auditionWindow(item,parts){
 if(!item||!Array.isArray(parts)||!Number.isFinite(item.start)||!Number.isFinite(item.end)||item.end<=item.start)return;
 const part=parts.find(p=>p.start<=item.start&&item.start<p.end);
 if(!part)return;
 const start=Math.max(part.start,item.start-.55),end=Math.min(part.end,item.end+.45);
 if(end-item.start<.01)return;
 return {start,end,focus:item.start,partial:item.end>part.end+.001};
}
// The evidence belongs to a gap in the source recording. Never carry it
// over a cut or into an interval another caption now covers. Use offsets
// so normal source clock translations preserve the evidence.
function speechGap(captions,index,parts){
  const cue=captions[index],gap=cue?.gapAfter;
  if(!gap||!Number.isFinite(gap.from)||!Number.isFinite(gap.to)||gap.from<0||
     gap.to-gap.from<.3||gap.to-gap.from>5||cue.timing!=='aligned')return;
  const start=cue.start+gap.from,end=cue.start+gap.to;
  const last=timedWords(cue)?.at(-1);
  if(!last||last.end>start||start-last.end>5||!Array.isArray(parts)||
     !parts.some(p=>cue.start>=p.start-.001&&end<=p.end+.001)||
     captions.some((c,i)=>i!==index&&c.start<end&&c.end>start))return;
  return {start,end};
}

function resolveGap(captions,index,parts,text){
  const gap=speechGap(captions,index,parts);
  if(!gap)return;
  const dismiss=text===null;
  if(!dismiss&&(typeof text!=='string'||!text.trim()||text.length>2000||captions.length>=500))return;
  const out=captions.slice(),cue=out[index]={...captions[index]};
  delete cue.gapAfter;
  if(!dismiss){
    // If the original ASR block extends past its last word, shorten only
    // that empty tail. No rescaling of the existing spoken words.
    if(cue.end>gap.start){cue.end=gap.start;cue.manual=true}
    const line={...gap,text:text.trim(),manual:true};
    if(cue.language)line.language=cue.language;
    out.splice(index+1,0,line);
  }
  return out;
}

// The review queue follows the edited order. An omitted word must not
// become the first review item merely because it was in the source.
function spellingChecks(cues,parts){
  const checks=[];
  for(const [i,cue] of cues.entries()){
    if(!cue.words?.some(w=>w.checkText===true))continue;
    const words=timedWords(cue);
    if(!words)continue;
    for(const [j,w] of words.entries()){
      if(w.checkText!==true)continue;
      const part=parts.findIndex(p=>p.start<=w.start&&w.start<p.end);
      if(part>=0)checks.push({i,j,part,start:w.start});
    }
  }
  return checks.sort((a,b)=>a.part-b.part||a.start-b.start);
}

// Source-time windows issued by story analysis can have no preceding cue
// at all. Never offer an action, a cut-away or words which already exist.
// Keep each suggestion inside one playing part, even after reordering.
function mergeAudioSpans(spans){
 const out=[];
 for(const {start,end} of spans.slice().sort((a,b)=>a.start-b.start)){
  const prev=out.at(-1);
  if(prev&&prev.end>=start)prev.end=Math.max(end,prev.end);
  else out.push({start,end});
 }
 return out;
}
const finiteSpan=r=>r&&Number.isFinite(r.start)&&Number.isFinite(r.end)&&r.start>=0&&r.end>r.start;
function missingSpeech(captions,gaps,parts,checked=[],aligned){
 if(!Array.isArray(gaps)||!Array.isArray(parts)||!Array.isArray(captions))return [];
 const spans=mergeAudioSpans(gaps.filter(g=>finiteSpan(g)&&g.kind==='audio'));
 if(!spans.length)return [];
 const busy=mergeAudioSpans([...captions.filter(c=>finiteSpan(c)&&c.text?.trim()),
  ...(Array.isArray(checked)?checked.filter(finiteSpan):[]),
  ...(aligned??captions.map((_,i)=>speechGap(captions,i,parts)).filter(Boolean))]);
 const out=[];
 const add=(start,end)=>{
  if(end-start>=.3)out.push({start,end});
 };
 for(const part of parts.filter(finiteSpan)){
  for(const gap of spans){
   let a=Math.max(gap.start,part.start);
   const b=Math.min(gap.end,part.end);
   if(b-a<.3)continue;
   for(const used of busy){
    if(used.start>=b)break;
    if(used.end<=a)continue;
    add(a,used.start);
    a=used.end;
    if(a>=b)break;
   }
   add(a,b);
  }
 }
 return out;
}
function checkedAudio(spans,gaps){
 if(!Array.isArray(spans)||spans.length>500||!spans.every(finiteSpan))return;
 if(!spans.length)return [];
 const windows=mergeAudioSpans(Array.isArray(gaps)?gaps.filter(g=>finiteSpan(g)&&g.kind==='audio'):[]);
 const clean=mergeAudioSpans(spans);
 if(clean.every(s=>windows.some(g=>s.start>=g.start&&s.end<=g.end)))return clean;
}
function reviewSpeech(doc,gaps,offer,text,interval=offer){
 if(doc.locks?.captions||!finiteSpan(offer)||!finiteSpan(interval))return;
 const {captions,segments,checkedSpeech=[]}=doc;
 if(!missingSpeech(captions,gaps,segments,checkedSpeech)
    .some(g=>g.start===offer.start&&g.end===offer.end))return;
 if(interval.start<offer.start||interval.end>offer.end||interval.end-interval.start<.1)return;
 if(text===null){
  const next=checkedAudio([...checkedSpeech,interval],gaps);
  if(next)return {checkedSpeech:next};
  return;
 }
 if(typeof text!=='string'||!text.trim()||text.length>240||captions.length>=500)return;
 const line={start:interval.start,end:interval.end,text:text.trim(),manual:true};
 const rows=captions.slice(),after=rows.findIndex(c=>c.start>=line.end);
 const index=after===-1?rows.length:after;
 rows.splice(index,0,line);
 return {captions:rows,index};
}

const api={missingSpeech,checkedAudio,reviewSpeech,spellingChecks,contextTop,contextTopFor,contextTiming,contextPose,contextBox,contextWarnings,captionPlacement,auditionWindow,speechGap,resolveGap,editCaption,estimateCaption,regeneratedCaptions,titleEmoji,titleFont,claughCaptions,imageEdge,tiktokTitleY,titleBelowTabsY,stageTitle,titleInks,titleColor,semanticAccent,claughKeywords,titleWords,titleBands,goldTitle,goldLines,montageCaptions,captionsFor,openingQuestion,draftName,safeZone,sparseSegment,timedWords,timestampedSegments};
if(typeof module==='object')module.exports={...api,captionBounds};
else globalThis.clipverseCaptions=api;
})();
