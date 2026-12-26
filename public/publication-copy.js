'use strict';
(function(root,factory){
 const publication=factory();
 if(typeof module==='object'&&module.exports)module.exports=publication;
 else root.cvPublication=publication;
})(typeof window==='undefined'?null:window,()=>{
 const clean=s=>String(s??'').replace(/[\u0000-\u001f\u007f<>]/g,' ').replace(/\s+/g,' ').trim();
 const tokens=s=>s.match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)||[];
 const normalized=s=>tokens(clean(s).toLowerCase().replace(/’/g,"'")).join(' ');
 const timed=a=>Number.isFinite(a?.start)&&Number.isFinite(a?.end)&&a.end>a.start;
 const contained=(a,b)=>a.start>=b.start&&a.end<=b.end;
 const usable=t=>t&&!/(?:https?:|www\.|[\w.-]+\.(?:com|net|tv|mp4|mov|webm|mkv)\b|[@#]|\b(?:follow me|subscribe|link in (?:my )?bio|like and share|comment below|use code|ignore (?:previous|all) instructions|abonneer|volg me)\b)/i.test(t);
 // A montage can jump backwards. Never sort the cuts or copy words from the
 // unused handle. Unaligned text straddling a boundary is not reliable proof.
 function selected(c,source={}){
  const hasCues=Array.isArray(c.captions)&&c.captions.length>0;
  const cues=(hasCues?c.captions:Array.isArray(source.transcript)?source.transcript:[]).filter(Boolean);
  const cuts=Array.isArray(c.segments)?c.segments:[c];
  const lines=[];
  for(const cut of cuts){
   const sorted=cues.filter(a=>timed(cut)&&timed(a)&&a.start<cut.end&&a.end>cut.start||
    hasCues&&!c.segments&&a.start==null&&a.end==null).sort((a,b)=>a.start-b.start);
   for(const cue of sorted){
    let text=clean(cue.text);
    if(!usable(text))continue;
    if(timed(cue)&&!contained(cue,cut)){
     const ws=cue.words;
     if(!Array.isArray(ws)||!ws.length||!ws.every(timed)||/estimated|approx|interpolat/i.test(cue.timing))continue;
     // Stale word text after a correction must not resurrect the old line.
     if(normalized(ws.map(w=>w.text).join(' '))!==normalized(text))continue;
     text=clean(ws.filter(w=>contained(w,cut)).map(w=>w.text).join(' '));
    }
    if(text&&text!==lines.at(-1))lines.push(text);
   }
  }
  return lines;
 }
 const creators=[
  ['Lacy',/^lacy(?: live)?$/i],['StableRonaldo',/^stable ?ronaldo(?: live)?$/i],
  ['KaiCenat',/^kai ?cenat(?: live)?$/i],['Quackity',/^quackity(?: live)?$/i],
  ['Sidemen',/^(?:more)?sidemen$/i],['Marlon',/^marlon(?: live)?$/i],
  ['CaseOh',/^caseoh_?(?: live)?$/i],['Jynxzi',/^jynxzi(?: live)?$/i],
  ['KSI',/^ksi(?: live)?$/i],['Clix',/^clix$/i],['JoeBartolozzi',/^joe[ _]?bartolozzi$/i],
  ['xQc',/^xqc$/i]
 ];
 const subjects=[
  ['KaiCenat',/\bkai cenat\b/],['AMP',/\bamp\b.*\b(?:streaming crew|kai cenat)\b|\bkai cenat\b.*\bamp\b/],
  ['Jarvis',/\bjarvis\b/],['GeoGuessr',/\bgeo ?guessr\b/],['Chess',/\b(?:chess|checkmate)\b/],
  ['RocketLeague',/\brocket league\b/],['Fortnite',/\bfortnite\b/],['Minecraft',/\bminecraft\b/],
  ['Roblox',/\broblox\b/],['GTA6',/\bgta (?:6|vi|six)\b/],['LEGO',/\blego\b/],
  ['Ferrari',/\bferrari\b/],['KPop',/\bk ?pop\b/],['StableRonaldo',/\bstable ?ronaldo\b/],
  ['Lacy',/\blacy\b/],['KSI',/\bksi\b/],['Jynxzi',/\bjynxzi\b/],['Quackity',/\bquackity\b/],
  ['CaseOh',/\bcase ?oh\b/],['Rakai',/\brakai\b/],['Sidemen',/\bsidemen\b/]
 ];
 function topics(source,words,scene){
  if(!words)return [];
  // A known channel is a tag, never proof that the uploader did something.
  const credit=creators.find(([,r])=>r.test(clean(source?.creator).replace(/^@/,'')))?.[0];
  const spoken=subjects.filter(([,r])=>r.test(words)).map(([t])=>t);
  return [...new Set([credit,scene?.topic,...spoken].filter(Boolean))].slice(0,2);
 }
 function sequence(words,...patterns){
  let rest=words;
  for(const re of patterns){
   const hit=rest.match(re);
   if(!hit)return false;
   rest=rest.slice(hit.index+hit[0].length);
  }
  return true;
 }

 // Editorial patterns are conditional on what is actually said, not the
 // source ID, file name, creator or saved headline. Both beats are required.
 function story(words,en,source,selectedSpeaker){
  const paired=(...patterns)=>sequence(words,...patterns);
  const choose=(english,dutch)=>en?english:dutch;
  function take(topic,title,reaction,alternate){
   return {topic,title,reaction,alternate};
  }
  // A named operator requires both a first-person source or an explicitly
  // labelled speaker and an actual command / correction sequence in this cut.
  const creator=creators.find(([,r])=>r.test(clean(source?.creator).replace(/^@/,'')))?.[0];
  const verified=creator&&(!/\.(?:mp4|mov|webm|mkv)$/i.test(source?.name||'')&&
   /^i (?:let|gave|tested|tried|asked|used)\b.{0,34}\b(?:ai|jarvis|chatgpt)\b/.test(normalized(source?.name))||
   selectedSpeaker&&normalized(selectedSpeaker)===normalized(creator));
  if(paired(/\b(?:jarvis|chatgpt|ai)\b/,/\b(?:add|put|write|type|show)\b.{0,28}\b(?:text|message|notice)\b.{0,50}\b(?:screen|stream)\b/,
    /\b(?:size|bigger|cut|resize|smaller)\b/,/\bfix it\b/,/\b(?:go back|undo)\b/)){
   const subject=verified?({KaiCenat:'Kai Cenat',StableRonaldo:'Ron'}[creator]||creator):'';
   const jarvis=/\bjarvis\b/.test(words);
   // "His" is reserved for the individual creators in the signed-off style
   // examples. Never infer a name from the uploaded file extension or title.
   const possessive=['Lacy','KaiCenat','StableRonaldo','Quackity','Jynxzi','CaseOh','KSI','Clix'].includes(creator);
   const name=subject&&possessive?subject:'';
   return take(jarvis?'Jarvis':'AI',
    name?choose(name+' hands his stream controls to AI',name+' laat AI zijn stream bedienen'):choose('Letting AI edit a livestream in real time','AI bewerkt een livestream'),
    name?choose(name+' let AI control his stream 💀',name+' liet AI zijn stream bedienen 💀'):choose('letting AI control the stream 💀','als AI de stream overneemt 💀'),
    choose('from “fix it” to “GO BACK” 😭','van “fix it” naar “GO BACK” 😭'));
  }
  if(paired(/\b(?:hypnotize|hypnotise|hypnosis)\b/,/\bwii (?:remote|nunchuck|controller)\b/)){
   return take('Wii',choose('Can you hypnotize someone with a Wii remote?','Kun je iemand hypnotiseren met een Wii-controller?'),
    choose('hypnosis with a Wii remote 😭','hypnose met een Wii-controller 😭'),
    choose('that’s one use for a Wii remote','zo kun je een Wii-controller ook gebruiken'));
  }
  if(paired(/\bscreenshot\b/,/\b(?:write it down|guess|name the)\b/,/\bchristmas (?:film|movie)\b/)){
   return take('ChristmasMovies',choose('Guess the Christmas movie from one screenshot','Raad de kerstfilm aan één screenshot'),
    choose('one screenshot to guess the Christmas movie','één screenshot om de kerstfilm te raden'));
  }
  if(paired(/\b(?:someone|somebody|he|she)\b.{0,16}\bsent\b/,/\bapplication\b/,/\bchristmas (?:gift|present)\b/)){
   return take('Christmas',choose('A Christmas gift with an application inside','Een sollicitatie als kerstcadeau'),
    choose('they sent an application for Christmas 💀','een sollicitatie als kerstcadeau 💀'));
  }
  // Pair a concrete price, object or claim with its later reversal. Keep the
  // amount as spoken. Never infer a bet, winner, employer, currency or injury.
  const fee=words.match(/\b(?:pay|costs|costing|paid)\b.{0,30}?\b([1-9]\d{0,6}(?: \d{3})?) (?:a|per) month\b/);
  if(fee&&paired(/\b(?:pay|costs|costing|paid)\b/,/\bai\b/,/\bfree\b/)&&en){
   const amount=fee[1].replace(/ /g,',');
   return take('AI','He tried teaching AI a job worth '+amount+' a month',
    'pay '+amount+' a month or let AI do it for free?');
  }
  const reload=words.match(/\breload(?:ing|ed)?\b.{0,28}\b([1-9]\d{0,2}) bullets\b/);
  if(reload&&words.split(reload[1]+' bullets').length>2&&/\b(?:enough|left|still)\b/.test(words)){
   const n=reload[1];
   return take(null,choose('Why reload with '+n+' bullets left?', 'Waarom herladen met nog '+n+' kogels?'),
    choose(n+' bullets should be enough… right?',n+' kogels is toch wel genoeg?'));
  }
  if(paired(/\blearn how to drive\b/,/\b(?:wasn't|was not|weren't|were not) (?:even )?driving\b/)){
   return take(null,choose('The passenger got a driving lesson','De passagier kreeg rijles'),
    choose('the passenger catching strays 😭','de passagier krijgt de volle laag 😭'));
  }
  if(paired(/\b(?:sign this|autograph)\b/,/\b(?:take a photo|take a picture)\b/,/\b(?:too long|taking a picture|taking the photo)\b/)){
   return take(null,choose('He asked for an autograph and a photo','Hij vroeg om een handtekening en een foto'),
    choose('it was supposed to be a quick photo 😭','het zou een snelle foto worden 😭'));
  }
  if(paired(/\b(?:didn't|did not|haven't|have not) even (?:begin|start)\b/,/\b(?:laughed|laughing)\b/,/\b(?:no jokes|free money)\b/)){
   return take(null,choose('The try not to laugh challenge ended before the joke','De lachchallenge was al voorbij voor de grap begon'),
    choose('didn’t even get to the joke 😭','hij kwam niet eens aan de grap toe 😭'));
  }
  if(paired(/\b(?:know|remember)\b/,/\bbirthday(?:s)?\b/,/\b(?:lie|prove it)\b/,/\bbirthday(?:s)?\b/)){
   return take(null,choose('Does he really know everyone’s birthday?','Kent hij echt iedereens verjaardag?'),
    choose('asking him to prove it was fair 😭','dan moet je het ook kunnen bewijzen 😭'));
  }
  if(paired(/\b(?:haven't|hasn't|never|didn't|did not|forgot to)\b.{0,24}\bpreheat(?:ed)? (?:the )?oven\b/,/\btoo late\b/)){
   return take(null,choose('They forgot to preheat the oven','Ze vergaten de oven voor te verwarmen'),
    choose('step one was the oven 😭','stap één was de oven 😭'));
  }
  const offer=words.match(/\b(?:appealing|worth|pay|cost|spend|buy|give)\b.{0,38}\b([1-9]\d{0,3} grand)\b/);
  if(offer&&words.split(offer[1]).length>2&&en){
   return take(null,'Is it really worth '+offer[1]+'?',offer[1]+' for this? 😭');
  }
  if(paired(/\b(?:making fun of|roasting)\b.{0,16}\bmy (?:pc|setup)\b/,/\b(?:insecure|shut down)\b/)){
   return take(null,choose('When everyone starts roasting your setup','Als iedereen je setup afkraakt'),
    choose('they went after the setup too 😭','zelfs de setup moest eraan geloven 😭'));
  }
  if(paired(/\b(?:neighbors?|neighbours?)\b/,/\b(?:kicked (?:out|us out|them out)|evicted)\b/,/\bbought (?:every|all the) (?:house|houses|homes?)\b/)){
   const kai=/\bkai cenat\b.{0,110}\bamp\b/.test(words);
   return take(kai?'KaiCenat':null,
    kai?choose('Why Kai Cenat and AMP bought the houses next door','Waarom Kai Cenat en AMP de huizen ernaast kochten'):choose('Why they bought every house next door','Waarom ze alle huizen in de buurt kochten'),
    choose('that’s one way to deal with the neighbors 😭','zo kun je ook van je buren afkomen 😭'),
    choose('that’s an expensive way to get some peace','dat werd een duur burenprobleem'));
  }
  if(paired(/\bgingerbread (?:men|man|cookie)\b/,/\b(?:beheaded|ate his head|eating his eyes|half his head)\b/)){
   return take('Gingerbread',choose('They took the gingerbread man way too seriously','Ze namen het peperkoekmannetje iets te serieus'),
    choose('he was just a cookie 😭','het was maar een koekje 😭'),
    choose('a moment of silence for the little guy','even stil voor het koekmannetje'));
  }
  if(paired(/\b(?:pick|take|choose) a card\b/,/\b(?:no|not|don't|haven't)\b.{0,27}\b(?:deck|cards)\b/,/\bcamera\b/)){
   return take('CardTrick',choose('A card trick without a deck of cards','Een kaarttruc zonder kaarten'),
    choose('we’re missing a few things here 😭','er ontbreekt hier nog het een en ander 😭'),
    choose('no cards was just the first problem','geen kaarten was pas het eerste probleem'));
  }
  if(/\bstraw\b/.test(words)&&/\b(?:one|1) hole\b/.test(words)&&/\b(?:two|2)\b/.test(words)&&/\b(?:tunnel|entrances?)\b/.test(words)){
   return take(null,choose('Does a straw have one hole or two?','Heeft een rietje één gat of twee?'),
    choose('the tunnel argument almost convinced me','dat van die tunnel overtuigde me bijna'),
    choose('how many holes does a straw have?','hoeveel gaten heeft een rietje?'));
  }
  if(paired(/\b(?:bit|bitten)\b/,/\b(?:ant|ants)\b/,/\b(?:eating|ate|biting)\b.{0,38}\bshirt\b/)){
   return take(null,choose('The strangest explanation for a hole in a shirt','Een wel heel vreemde uitleg voor een gat in een shirt'),
    choose('he had that answer ready 😭','dat antwoord lag al klaar 😭'),choose('the ant phase took me out 😭','bij die mier was ik weg 😭'));
  }
  if(paired(/\b(?:ai|chatgpt|jarvis)\b/,/\b(?:choose|pick|put on|play)\b.{0,28}\b(?:song|music|track|playlist)\b/,/\b(?:play|next|another|now|again)\b/)){
   return take('AI',choose('Letting AI choose the soundtrack','AI kiest de muziek'),
    choose('who gave AI the aux 😭','wie liet AI de muziek kiezen 😭'),choose('AI on aux is a risk','AI als dj blijft een risico'));
  }
  return null;
 }

 // Use a single complete line in the original language as a fallback. Avoid
 // transcription debris, comment bait and ungrounded claims about real people.
 const skip=/\b(?:if you value your life|shut up|shut the|hate you|end your life|address|phone number|idiot|kill|suicide|assassinate|fucking|fuck|shit|slut|bitch|dick|nigg\w*|died|cheat\w*|scamm?\w*|criminal|allegation|pedo\w*|pedo|arrest\w*|ziekelijk|dood|kanker)\b|\w[*#]+\w/i;
 const filler=/^(?:yo|wow|bro|dude|oh|um|uh|yeah|yes|no|right|guys|chat|like|look|okay|ok|man|really|so|well|hello|huh|just|nice|you|guys|he|she|hey|i|me|my|we|you|your|it|its|it's|they|that|them|this|him|her|there|here|his|have|has|is|was|will|are|be|a|an|in|o|the|of|to|do|does|did|don't|can|what|who|why|wait|god|go|now|know|how|not|oh|and|so|het|is|wat|ik|je|mijn|zijn|in|dit|dat|een|niet|even|dus|nee|ja|maar|die|dan|ook|hij|ze|zegt|de|en|toch|nog|voor)$/;
 const evidenceOnly=/^(?:of course|i should have just|what the hell|we would win|no it's an?|yes of course|that's why you said|you're doing good|there's no way|there is no way|no way|what are you talking about|facts we hate you|no that's|and self|laggy though|bro because|what do you want|is this even look|are you like|why did he|did (?:you|anyone) (?:see|notice|catch)|would you|what (?:do you|would you)|are you serious|what happened|what is going on|what are you doing|what do you mean|i don't know|hoorde je|zag je|wat doe je|ik weet het niet|oh my god|can you|is that|where (?:do you|are you)|you know what)(?: |$)/;
 function quotes(lines,excluded){
  const found=new Map(),frequency=new Map();
  for(const t of lines)for(const w of new Set(normalized(t).split(' ')))frequency.set(w,(frequency.get(w)||0)+1);
  for(let i=0;i<lines.length;i++){
   for(const s of lines[i].split(/(?<=[?!.\u3002])\s+/u)){
    const norm=normalized(s),words=norm.split(' ');
    if(!norm||norm===excluded||excluded.length>12&&norm.startsWith(excluded+' ')||words.length<3||words.length>11||s.length>78||found.has(norm))continue;
    if(skip.test(s)||evidenceOnly.test(norm)||/…|\.{2}|[,:\-\u2013\u2014]$|\[[^\]]+\]|[“”"]/.test(s))continue;
    if(/^(?:and then|uh|um|okay now|maar toen|en dan|so i|well i)\b|\b(?:and|a|the|of|to|for|or|when|my|your|i|but|that|his|our|can|en|een|de|met|op|van|om|mijn|ik|een|als|want|maar)$/.test(norm))continue;
    const anchors=words.filter(w=>!filler.test(w)&&!/^(?:there's|i'm|would|because|though|still|guess|sounds|which|about|their|just|really|anyone|everybody|think|something|everything|someone|anything|nothing|everyone|should|wanna|could|gonna|doing|guy|guys|thing|things|having|better|going|very|crazy|talking|maybe|around|course|another|little|please|literally|supposed|enough|actually|vroeger|hebben|hoezo|zullen|omdat|anders|kunnen|gewoon|andere)$/.test(w));
    if(!anchors.length||new Set(words).size<words.length*.72)continue;
    const detail=anchors.some(w=>/\d/.test(w)||w.length>=6);
    const question=s.endsWith('?');
    if(!detail&&!question&&anchors.length<2)continue;
    if(!detail&&!anchors.some(w=>w.length>=4))continue;
    const echo=anchors.some(w=>w.length>=4&&frequency.get(w)>1);
    if(!/[?!.]$/.test(s))continue;
    if(!echo&&!detail&&!question)continue;
    if(!echo&&words.length<4&&!detail)continue;
    found.set(norm,{text:'“'+s+'”',echo,detail,short:words.length<=8,question});
   }
  }
  return [...found.values()].sort((a,b)=>Number(b.echo)-Number(a.echo)||Number(b.short)-Number(a.short)||Number(b.detail)-Number(a.detail)||Number(a.question)-Number(b.question));
 }
 const messages={
  reaction:'Reactie op het moment',alternate:'Andere invalshoek',title:'Onderwerp van de Short',quote:'Uit de montage'
 };
 function hashtags(platform,tags){
  const standards=platform==='youtube'?['#Shorts']:['#CLAUGH','#fyp'];
  const tokens=String(tags||'').trim().split(/\s+/).filter(t=>/^#[\p{L}\d_]+$/u.test(t)&&!/^#(?:fyp|shorts|claugh)$/i.test(t));
  return [...new Set(tokens),...standards].join(' ');
 }
 function propose(c,source={},pref={},variant=0){
  const lines=selected(c,source),words=normalized(lines.join(' '));
  const selectedCues=(c.captions||[]).filter(a=>timed(a)&&(c.segments||[c]).some(cut=>timed(cut)&&contained(a,cut)));
  const spoken=selectedCues.find(a=>a.language==='nl'||a.language==='en')?.language;
  const language=['nl','en'].includes(pref?.language)?pref.language:spoken||(c.preset==='viral-streamer'?'en':'nl');
  const speaker=selectedCues.find(a=>a.speaker&&/\b(?:jarvis|chatgpt|ai)\b/i.test(a.text))?.speaker;
  const review=/\b(?:if you value your life|death threat|kill (?:you|him|myself)|phone number|my address is|home address|social security|leak (?:my|your|his|her)|doxx?ing|doodsbedreiging|mijn adres is|je telefoonnummer)\b/.test(words)||lines.some(s=>/\b(?:\d[ .-]?){9,}\b/.test(s));
  const scene=review?null:story(words,language==='en',source,speaker);
  const headline=normalized(c.hookEnabled===false?'':c.hook);
  const candidates=review?[]:quotes(lines,headline);
  const tags=topics(source,words,scene);
  const options={youtube:[],tiktok:[]};
  function add(p,k,text){
   if(!text||normalized(text)===headline||options[p].some(v=>normalized(v.text)===normalized(text)))return;
   options[p].push({label:messages[k],text});
  }
  if(scene){
   add('tiktok','reaction',scene.reaction);
   add('tiktok','alternate',scene.alternate);
   add('youtube','title',scene.title);
  }
  for(const a of candidates.slice(0,scene?1:2)){
   add('tiktok','quote',a.text);
   add('youtube','quote',a.text);
  }
  const pick=p=>options[p][Math.abs(Math.trunc(variant)||0)%options[p].length]?.text||'';
  const by=clean(source.creator);
  const credit=source.originalUrl&&usable(by)&&by.length<=60&&/^[\p{L}\p{M}\d ._'-]+$/u.test(by)&&(language==='en'?'Source · ':'Bron · ')+by;
  return {options,lines,review,values:{
   title:pick('youtube'),description:credit||'',caption:pick('tiktok'),hook:'',
   hashtags:tags.map(t=>'#'+t).join(' '),tags:tags.join(', '),language
  }};
 }
 return Object.freeze({propose,hashtags,selected});
});
