'use strict';
// A source share is a cumulative ratio. A recommendation decision is a
// dated observation. Neither can establish when the other happened.
const grouped=/origine|origin|hergebruik|reus|laagwaardig|low.quality|QR[ -]?code|watermark/i;
const decisions=['pending','denied','granted'];
// A manual description of this Short. The source, cut count, rights and
// Content ID status cannot select a category or predict recommendations.
const shortsOriginality={
 unknown:{label:'Nog onbekend',prompt:'Vergelijk de Short met de bron en je recente Shorts. Wat ontdekt de kijker hier voor het eerst?'},
 own:{label:'Eigen opname',prompt:'Wat heb je zelf gefilmd of uitgevoerd? Een schermopname van andermans stream blijft materiaal van die maker.'},
 editorial:{label:'Eigen verhaal of uitleg',prompt:'Welke samenhang maak je zichtbaar? Noem bijvoorbeeld het moment waarop je een eerdere belofte naast de afloop zet. Dat kan ook zonder voice-over.'},
 surface:{label:'Alleen selectie of opmaak',prompt:'Blijft het verhaal van de bron gelijk na het inkorten, uitsnijden of ondertitelen? Noteer wat er nu verandert en welk nieuw inzicht je eventueel kunt toevoegen.'}
};
function hasNotice(s){
 return s.eligibility==='restricted'||decisions.includes(s.appeal);
}
function reminder(snapshot){
 const {scope,notice,appeal,eligibility}=snapshot;
 if(scope==='account')return 'Controleer de melding op het account zelf. Leg het besluit apart vast van de cijfers van deze video.';
 if(appeal==='pending')return 'Het bezwaar loopt. Bewaar de originele montage en voeg het besluit pas toe als TikTok dat toont.';
 if(appeal==='denied')return 'Bezwaar afgewezen. Bewaar het besluit bij deze post. Kijk bij een volgende montage wat je zelf aan het verhaal toevoegt.';
 if(appeal==='granted')return eligibility==='restricted'?'Het bezwaar en de getoonde beperking spreken elkaar tegen. Controleer de huidige status in Studio.':'Bezwaar toegekend. Bekijk het bereik na het besluit apart van de periode ervoor.';
 if(grouped.test(notice||''))return 'Vergelijk deze export met de bron. Bewaar de tijdcodes en omschrijf wat jouw montage toevoegt. Controleer de melding en maak alleen bezwaar als de beoordeling volgens jou onjuist is.';
 return 'Controleer de beperking en de reden in TikTok Studio. Bewaar het besluit bij deze post.';
}
function history(rows){
 const latest=rows.at(-1),incident=rows.findLast(hasNotice);
 if(!incident)return null;
 const current=latest===incident;
 const resolved=incident.appeal==='granted'&&incident.eligibility!=='restricted';
 const flow=incident.appeal;
 const earlier=latest.eligibility==='noNotice'?'Nu geen melding gezien':latest.eligibility==='eligible'?'Nu geschikt gemeld':'Status nu onbekend';
 const label=current?(
  flow==='pending'?'Bezwaar loopt':flow==='denied'?'Bezwaar afgewezen':
  resolved?'Bezwaar toegekend':flow==='granted'?'Status controleren':
  incident.scope==='account'?'Accountmelding':'Beperking gemeld'
 ):earlier;
 const advice=current?reminder(incident):
  (latest.eligibility==='eligible'?'Er is later geschiktheid gemeld. Bekijk de periodes apart.':
   'Een eerdere beperking staat nog in de geschiedenis. Een ontbrekend bericht bewijst niet dat het bezwaar is toegekend.');
 return {label,advice,current,notice:incident.notice,scope:incident.scope,appeal:incident.appeal||'unknown',
  at:incident.at,decisionAt:incident.decisionAt||null,firstObserved:incident.firstObserved||null,
  restricted:current&&!resolved,grouped:grouped.test(incident.notice||'')};
}
// The project cannot know authorship from pixels, cuts or a rights checkbox.
// Surface the evidence a reviewer can check. Never claim a platform verdict.
function review(segments,related,origin){
 const runs=require('../public/cut-order').runs(segments);
 const relevant=related.filter(p=>p.restriction&&p.restriction.checks.includes('contribution'));
 const sorted=relevant.map(r=>({...r,priority:['Dezelfde clip','Dezelfde bron','Dezelfde maker','Accountmelding','Andere post met melding'].indexOf(r.match)}))
  .sort((a,b)=>a.priority-b.priority||String(b.restriction.observed||'').localeCompare(String(a.restriction.observed||'')));
 const single=runs.length===1;
 const closest=sorted[0];
 return {
  runs:runs.length,
  label:single?'Eén doorlopend fragment':runs.length+' losse fragmenten',
  source:single?{start:runs[0].start,end:runs[0].end}:null,
  explanation:single?'De basistijdlijn volgt één stuk van de bron. Kijk ook naar wat je zelf hebt opgenomen of uitgelegd.':
   'Controleer wat de kijker door de combinatie van de fragmenten ontdekt. Een extra knip bewijst geen eigen bijdrage.',
  prompt:'Is dit je eigen opname? Noteer de herkomst. Bij materiaal van een ander, beschrijf welk nieuw inzicht, commentaar of verhaal je toevoegt. Toestemming, uitsnede en ondertitels zijn aparte controles.',
  count:relevant.length,
  closest:closest?{match:closest.match,video:closest.video,title:closest.title,notice:closest.restriction.notice,
   observed:closest.restriction.observed,appeal:closest.restriction.appeal,scope:closest.restriction.scope}:null,
  derived:!!origin?.derived
 };
}
module.exports={history,reminder,review,hasNotice,grouped,shortsOriginality};
