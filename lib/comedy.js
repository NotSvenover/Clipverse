// Window times for analysis, source times for editable segments.
function tune(pick,{segments,laughs,levels,visuals,offset,model}){
 const {start,end,peak}=pick;
 const lines=segments.filter(s=>s.end>start&&s.start<end);
 const hits=(laughs||[]).filter(h=>h.time>=start&&h.time<end);
 const reaction=hits.find(h=>h.score>=.32&&Math.abs(h.time-peak)<5&&
  hits.some(k=>k!==h&&Math.abs(k.time-h.time)<1.1)&&
  lines.some(s=>s.start<h.time-.3&&s.end>=h.time-3));
 const promo=lines.some(s=>/\b(?:subscribe|sponsored|promo code|discount code)\b/i.test(s.text));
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
   const protect=peak>=a-1&&peak<=b+1||hits.some(h=>h.time>=a-1&&h.time<=b+1)||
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
 plan.learningAdjustment=model(end-start-removed,!!plan.components?.laughter);
 plan.score=Math.max(0,Math.min(100,pick.score+bonus+plan.learningAdjustment));
 return plan;
}
module.exports={tune};
