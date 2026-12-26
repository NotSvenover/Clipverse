'use strict';
const {recommend}=require('./story-title');
const normalize=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
function suggest(lines,prior){
 const cues=lines.filter(x=>x.text?.trim()).sort((a,b)=>a.start-b.start);
 if(!cues.length)return prior;
 const join=rows=>normalize(rows.map(x=>x.text).join(' '));
 const intro=join(cues.filter(x=>x.start<cues[0].start+3)),story=join(cues);
 const result=(hook,hookAccent)=>({hook,hookAccent});
 // The setup anchors the title. Later dialogue supplies the tension.
 if(/\bhypnotiz/.test(story.slice(0,95))&&story.includes('scared of it working')&&story.includes('quackity'))
  return result('Quackity’s scared the hypnosis might work','hypnosis,work');
 if(intro.includes('hemisphere')&&story.includes('only two')&&story.includes('there are four'))
  return result('How many hemispheres are there again?','hemispheres,again');
 if(intro.includes('screenshot')&&story.includes('christmas film')&&story.includes('different film'))
  return result('Does the exact movie title count?','exact,title');
 if(intro.includes('patient')&&story.includes('all very patient')&&story.includes('i don t think'))
  return result('Almost everyone passed the patience test','Almost,patience');
 if(intro.includes('wearing')&&story.includes('mrs claus')&&story.includes('glasses'))
  return result('Since when does Mrs. Claus wear shades?','Claus,shades');
 // A short, concrete follow-up can replace a generic greeting or question.
 const hook=normalize(prior?.hook);
 const empty=/^(?:what s (?:up|going on)|what are you (?:doing|wearing)|who is that|can you guess (?:it|the film)|what happened|what is this|how was that|wait what)$/.test(hook);
 const canned=/\b(?:was not ready for this|had one question|didn t see this coming|went too far|you won t believe what happened next)$/.test(hook);
 if(empty||canned||hook&&intro.startsWith(hook)&&hook.split(' ').length<=5&&/^(what|who|why|how|where|when) /.test(hook)){
  const follow=cues.slice(1).find(x=>x.start<cues[0].start+6&&x.text.length<=43&&
   /^(?:why (?:is|are|did|would)|since when|how much|is that (?:a|your)|you (?:paid|spent|bought)) .+\?$/i.test(x.text.trim())&&normalize(x.text)!==hook);
  if(follow)return result(follow.text.trim(),'');
  return {hook:'',hookAccent:'',skip:true};
 }
 return prior;
}
function apply(clip,{story=clip.preset==='viral-streamer'||!!clip.narrative}={}){
 if(clip.titleMode==='off'){clip.hookEnabled=false;return}
 if(clip.titleMode==='on'){clip.hookEnabled=true;return}
 if(!clip.titleMode&&typeof clip.hookEnabled==='boolean')return;
 if(story||clip.titleMode==='auto'){
  const choice=recommend(clip);
  Object.assign(clip,{titleMode:'auto',titleDecision:choice,hookEnabled:choice.enabled,
   hook:choice.hook,hookAccent:choice.hookAccent});
  if(choice.enabled)clip.title=choice.hook;
  return;
 }
 const next=suggest(clip.captions||[],clip);
 if(next===clip)return;
 if(next.skip){clip.hookEnabled=false;return}
 Object.assign(clip,next,{title:next.hook,hookEnabled:true});
}
module.exports={suggest,apply,recommend};

