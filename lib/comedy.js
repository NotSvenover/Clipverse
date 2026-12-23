// Window times for analysis, source times for editable segments.
function tune(pick,{segments,laughs,levels,visuals,offset,model}){
 const {start,end,peak}=pick;
 const lines=segments.filter(s=>s.end>start&&s.start<end);
 const hits=(laughs||[]).filter(h=>h.time>=start&&h.time<end);
 const reaction=hits.find(h=>h.score>=.32&&Math.abs(h.time-peak)<5&&
  hits.some(k=>k!==h&&Math.abs(k.time-h.time)<1.1)&&
  lines.some(s=>s.start<h.time-.3&&s.end>=h.time-3));
 const promo=lines.some(s=>promotion(s.text));
 const tease=/\b(?:guess what happens|let['’]s (?:play|watch|check out)|next (?:clip|round)|on to the next)\b/i.test(lines.at(-1)?.text||'');
 const sensitive=lines.some(s=>/\b(?:leak|doxx?|home address|phone number)\b/i.test(s.text));
 const bonus=tease?-18:promo?-12:reaction&&!pick.components?.laughter?Math.round(4+reaction.score*6):0;
 const plan={...pick,sensitive};
 if(bonus>0){
  plan.components={...pick.components,laughter:reaction.score,responseSignal:true};
  plan.categories=[...new Set([...(pick.categories||[]),'Funny'])];
  plan.missing=pick.missing?.filter(x=>x!=='akoestische lachdetectie');
 }
 if(bonus)plan.explanation=(pick.explanation||'')+(tease?' Nieuwe aankondiging zonder afloop.':promo?' Promotietekst.':' Meerdere lachsignalen vlak na spraak.');
 if(tease)plan.unresolved=true;
 const parts=[];
 let head=start,removed=0,previous;
 for(const line of lines){
  if(previous&&line.start-previous.end>=3.2){
   const a=previous.end+.8,b=line.start-.55;
   const protect=pick.storyArc||peak>=a-1&&peak<=b+1||hits.some(h=>h.time>=a-1&&h.time<=b+1)||
    /[?…]\s*$/.test(previous.text)||pick.laughCut;
   const from=Math.floor(a),to=Math.ceil(b);
   const calm=(series,max)=>series.length>=to&&series.slice(from,to).every(n=>n<max);
   if(!protect&&a-head>=1&&end-b>=1&&end-start-removed-(b-a)>=8&&
      calm(levels,.012)&&calm(visuals,.025)&&parts.length<3){
    parts.push({start:offset+head,end:offset+a});
    head=b;removed+=b-a;
   }
  }
  if(!previous||previous.end<line.end)previous=line;
 }
 if(parts.length){
  plan.segments=[...parts,{start:offset+head,end:offset+end}];
  plan.explanation=(plan.explanation||'')+' '+removed.toFixed(1)+' s rustige pauze ingekort. Aanpasbaar op de tijdlijn.';
 }
 plan.learningAdjustment=model(end-start-removed,!!plan.components?.laughter,lines,start);
 plan.score=Math.max(0,Math.min(100,pick.score+bonus+plan.learningAdjustment));
 return plan;
}
// Exclude channel housekeeping even when the host laughs at their own introduction.
function promotion(text){
 return /\b(?:(?:un)?subscribe|sponsored|promo code|discount code|like (?:and|the video)|smash (?:that|the) like|link in (?:the )?description|welcome back to|today['’]s video)\b/i.test(text);
}
// Neither an excited voice nor the word "funny" is sufficient on its own.
function evidence(pick,segments,laughs){
 const {start,end,peak}=pick;
 const lines=segments.filter(x=>x.start>=start-.12&&x.end<=end+.12&&x.text.trim());
 if(pick.sensitive||pick.unresolved||!lines.length||
    segments.some(x=>x.end>start&&x.start<end&&promotion(x.text))||
    lines.some(x=>/\b(?:doxx?|leak|phone number)\b/i.test(x.text)))return null;
 const eligible=(laughs||[]).filter(h=>h.time>start+.6&&h.time-start<=12&&h.time<end-.3&&Math.abs(h.time-peak)<6);
 const hit=windows(eligible,end).find(({center})=>
  lines.some(s=>s.start<center-.4&&s.end>=center-3.5&&s.end<=center+1.6&&
   s.text.trim().split(/\s+/).length>=3&&!/^(?:ha|he|thank you|yeah|oh|wow|okay)[.!? ]*$/i.test(s.text)));
 if(hit)return 'Gelach vlak na een uitspraak';
 // A comeback without audible laughter needs a setup, a reply and an independent reaction.
 const punch=lines.find((s,i)=>i>0&&s.start-start<=12&&Math.abs(s.start-peak)<5&&
  /\b(?:look like|built like|hairline|forehead|roasted|violated|lijkt op|klinkt als)\b/i.test(s.text)&&
  s.start-lines[i-1].end<3&&s.end<end-.5);
 if(punch&&lines.some(s=>s.start>=punch.end&&s.start-punch.end<3&&
   /\b(?:no way|bro|what|nah|hell no|shut up|crazy|serieus|hou op)\b/i.test(s.text))&&
   (pick.components?.sharing>=50||pick.components?.audioChange>=55))return 'Opmerking met directe tegenreactie';
 return null;
}
function windows(hits,duration){
 const windows=[];
 for(const h of [...hits].sort((a,b)=>b.score-a.score)){
  if(h.score<.32||h.time<1||h.time>duration-1.15||windows.some(w=>Math.abs(w.center-h.time)<24))continue;
  if(!hits.some(k=>k.score>=.1&&Math.abs(k.time-h.time)>.2&&Math.abs(k.time-h.time)<=1.1))continue;
  windows.push({center:h.time,start:Math.max(0,h.time-18),end:Math.min(duration,h.time+13)});
 }
 return windows;
}
module.exports={tune,evidence,windows};
