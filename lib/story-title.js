(function(){
'use strict';

// Only name stakes supported by dialogue. A visual change, creator metadata
// or the candidate's working title cannot establish who did what.
const clean=s=>String(s||'').toLowerCase().replace(/[^a-z0-9$]+/g,' ').trim();
const join=rows=>clean(rows.map(c=>c.text).join(' '));
const without=(code,reason)=>({enabled:false,skip:true,code,reason,hook:'',hookAccent:''});
const reaction=/^(?:(?:oh|my|god|wow|bro|what|no|way|yes|yeah|wait|(?:ha+)+|okay|really|man|whoa|nah|right|nice|crazy|that s|wild|let s go|laughter|laughs|applause)(?: |$))+$/;
const boundary=/\b(?:next (?:round|player|video|clip|question|challenge|turn)|moving on|start over|new round|my turn now|sponsored|promo code|subscribe|phone number|home address|credit card|password|thanks for watching)\b/;

function premise(intro,story){
 const idea=(hook,hookAccent,topic,answer)=>({hook,hookAccent,topic,answer});
 if(/\bscreenshot\b/.test(intro)&&/\b(?:film|movie)\b/.test(story))
  return idea('Does the exact movie title count?','exact,title',/\b(screenshot|film|movie|title)\b/,/\b(different (?:film|movie)|wrong title|exact title)\b/);
 if(/\bhemispheres?\b/.test(intro)&&/\bonly two\b/.test(story))
  return idea('How many hemispheres are there again?','hemispheres,again',/\b(hemispheres?|only two|there are four)\b/,/\bthere are four\b/);
 if(/\b(?:pick|choose|take|remember)\b.*\bcard\b/.test(intro)&&/\b(?:deck|shuffle|trick|magic)\b/.test(story))
  return idea('Can they find the chosen card?','chosen,card',/\b(cards?|deck|shuffle|trick|magic|ace|hearts|spades|clubs|diamonds)\b/,/\b(?:that|this|it) (?:s |is |was )?(?:not )?(?:my|your|the) card\b|\b(?:right|wrong) card\b/);
 if(/\b(?:which|pick|choose|smallest|biggest)\b.*\b(?:gifts?|presents?)\b/.test(intro))
  return idea('What’s inside the chosen gift?','inside,gift',/\b(gifts?|presents?|box|package|pick|choose|open|inside|unwrap|smallest|biggest)\b/,/\b(?:in the box is|inside (?:is|was)|you got a |you won a )/);
 const item=intro.match(/\b(?:bought|ordered|paid for) (?:a|an|the|these|this|my|your) (shoes|sneakers|watch|car|bike|phone|jacket|shirt|console|controller|guitar|ticket|camera)\b/);
 if(item&&!intro.includes('$')&&!/\b(?:price|cost|how much)\b/.test(intro))
  return idea('What did the '+item[1]+' cost?',item[1]+',cost',new RegExp('\\b'+item[1]+'\\b|\\b(price|cost|paid)\\b'),/\b(?:paid|cost|costs|price was) (?:me )?\$\d+/);
 const prize=story.match(/\b(?:joke for|make \w+ laugh (?:and (?:you )?win|for)) (\$[1-9]\d{0,5})\b(?! \d)/);
 if(prize&&/\b(?:joke|make \w+ laugh)\b/.test(intro)&&!intro.includes(prize[1])&&story.split('$').length===2)
  return idea('A joke for '+prize[1]+'?', 'joke,'+prize[1],/\b(joke|laugh|laughed|laughing|funny|punchline|prize)\b/,/\b(?:laughed|didn t laugh|not funny|was funny|you win|you won)\b/);
 // Convert an explicit challenge into a question only when the target is
 // clarified after the opening. Never pull a number from the final score.
 const target=story.match(/\b(?:need to|have to|gotta) (score|hit|make|get|win|save) (one|two|three|four|five|six|seven|eight|nine|ten|[1-9]\d?) (goals?|shots?|rounds?|points?|games?|matches|kills?|saves?|baskets?|penalties)\b/);
 if(target){
  const [,verb,count,noun]=target;
  const subject=new RegExp('\\b'+noun.replace(/s$/,'')+'s?\\b');
  if(subject.test(intro)&&!intro.includes(count)&&!/\b(?:don t|doesn t|didn t|never|not|no longer) (?:need to|have to|gotta)\b/.test(story))
   return idea('Can they '+verb+' '+count+' '+noun+'?',count+','+noun,subject,/\b(?:made it|did it|missed|scored|won|lost|game over|time s up)\b/);
 }
}

function recommend(clip){
 const start=clip.start??0,end=clip.end??Infinity;
 if(clip.sensitive||clip.unresolved||clip.uncertainSpeech||clip.narrative?.warnings?.length)
  return without('review','Controleer eerst de spraak, het beeld en de afloop.');
 const cues=(clip.captions||[]).filter(c=>c.start>=start&&c.start<end&&(c.end??c.start)<=end&&clean(c.text)).sort((a,b)=>a.start-b.start);
 const intro=join(cues.filter(c=>c.start<start+3).map(c=>{
  if(c.words?.length)return {text:join(c.words.filter(w=>w.start>=start&&w.start<start+3))};
  // No word timings? A late word in a long sentence is not opening evidence.
  return (c.end??c.start)<=start+3?c:{text:''};
 }));
 if(!intro)return without('opening','De eerste drie seconden geven te weinig zekerheid over het onderwerp.');
 const story=join(cues);
 if(boundary.test(story))return without('review','Controleer de overgang naar een volgend onderwerp of gevoelige informatie.');
 const idea=premise(intro,story);
 if(!idea)return without('context','Geen extra context die de dialoog door de hele clip ondersteunt.');
 const {hook,hookAccent,topic,answer}=idea;
 if(story.includes(clean(hook))||(/\b(?:how many hemispheres|what s inside|can you find my card|exact (?:movie |film )?title)\b/.test(intro)))
  return without('duplicate','De opening stelt de vraag al.');
 const matches=c=>topic.test(clean(c.text))||answer.test(clean(c.text));
 const payoff=cues.findLast((c,i)=>i>0&&!c.text.trim().endsWith('?')&&!/^(?:is|are|did|was|could|can|will) /.test(clean(c.text))&&answer.test(clean(c.text)));
 if(!payoff||payoff.start<start+3)
  return without('payoff','Geen duidelijke latere reactie of uitkomst voor deze vraag.');
 const unrelated=c=>!matches(c)&&!reaction.test(clean(c.text));
 const beats=clip.narrative?.beats||[];
 const unverified=beats.some(beat=>{
  const rows=cues.filter(c=>c.start<beat.end&&(c.end??c.start)>beat.start);
  return !rows.length||rows.every(unrelated);
 });
 // A brief reference back to an object is plausible inside the story.
 // Don't assume the same for an unexplained gap or a new ending.
 const drift=cues.some((c,i)=>{
  if(i&&c.start-(cues[i-1].end??cues[i-1].start)>5)return true;
  if(!unrelated(c))return false;
  return c.start>payoff.start||!/^(?:this|that|it|which|the other|show me|look at|i picked|turn it|hold it|let me)\b/.test(clean(c.text))||
   (c.end??c.start)-c.start>3||i>0&&unrelated(cues[i-1]);
 });
 if(unverified||drift||end!==Infinity&&end-(cues.at(-1)?.end??payoff.start)>5)
  return without('drift','Niet elk deel van de clip past aantoonbaar bij dezelfde vraag.');
 const same=clean(clip.hook)===clean(hook);
 return {enabled:true,skip:false,code:'stakes',reason:'De titel verbindt de opening met de latere reactie en houdt de uitkomst geheim.',
  hook:same?clip.hook:hook,hookAccent:same&&clip.hookAccent||hookAccent};
}

if(typeof module==='object')module.exports={recommend};
else globalThis.cvStoryTitle={recommend};
})();
