(()=>{
 'use strict';
 // The account total in /goals is not the number of followers gained per clip.
 const fmt=n=>n==null?'—':n.toLocaleString('nl-NL',{maximumFractionDigits:2});
 const max=values=>values.reduce((best,n)=>Number.isFinite(n)&&(best==null||n>best)?n:best,null);
 function goals(parent,platform,rows,posts,node){
  if(platform==='instagram')return;
  const yt=platform==='youtube';
  const latest=posts.map(p=>p.snapshots.findLast(s=>!s.period||s.period==='lifetime')).filter(Boolean);
  const known=new Set(posts.map(p=>p.video));
  const historical=rows.filter(r=>!r.video||!known.has(r.video));
  const all=[...latest,...historical];
  const best=max(all.map(r=>r.views));
  const likes=max(all.map(r=>r.likes));
  const account=rows.find(r=>r.followers!=null);
  const bar=(label,value,target)=>{
   const line=node('div',parent,null,'evGoal');
   node('span',line,label);
   const count=node('span',line);
   node('b',count,fmt(value));
   node('span',count,' / '+fmt(target));
   if(value!=null){
    const progress=node('progress',line);
    progress.max=target;progress.value=Math.min(value,target);
    progress.setAttribute('aria-label',label);
   }else node('small',line,'Nog geen meting');
  };
  bar(yt?'Abonnees':'Volgers',account?.followers,yt?50:100);
  bar('Views op één clip',best,yt&&best>=2000?3000:yt?2000:5001);
  if(yt)bar('Likes op één Short',likes,200);
  node('p',parent,[
   account?'Account gemeten op '+new Date(account.at).toLocaleDateString('nl-NL')+'.':'',
   historical.length?'Inclusief losse doelmetingen.':'',
   yt?'Na 2.000 views wordt je doel 3.000.':''
  ].filter(Boolean).join(' '));
 }
 function archiveSummary(parent,summary,node){
  if(!summary?.retention?.some(r=>r.n))return;
  const n=summary.counts.reduce((a,b)=>a+b,0);
  node('h3',parent,'Oudere TikTok-reeks');
  node('p',parent,'Mediaan kijkersbehoud · '+summary.retention.map((r,i)=>(i?10:3)+' s · '+(r.value==null?'—':fmt(r.value)+'%')+' ('+r.n+' clips)').join(' · '));
  node('p',parent,fmt(summary.totals.shares)+' gedeeld · '+fmt(summary.totals.saves)+' opgeslagen · '+fmt(summary.totals.excluded)+' eigen shares buiten de telling. Per 1.000 weergaven · '+fmt(summary.comments?.perThousand)+' reacties · '+fmt(summary.followers?.perThousand)+' nieuwe volgers.');
  node('p',parent,'Mediane interacties per 1.000 views bij '+n+' vergelijkbare clips vanaf 300 views. Onder 20 s · '+fmt(summary.rates[0])+' ('+summary.counts[0]+' clips). Vanaf 20 s · '+fmt(summary.rates[1])+' ('+summary.counts[1]+' clips).');
  node('p',parent,'Een streepje bij de interacties betekent dat eigen acties of acties van bekenden niet volledig zijn gecontroleerd. De losse metingen sturen de clipselectie niet.');
 }
 function form(platform,r,ui,done){
  if(platform==='instagram')return;
  const {dialog,node,field,grid}=ui,yt=platform==='youtube';
  const d=dialog((yt?'YouTube Shorts':'TikTok')+' · Losse doelmeting');
  node('p',d,'Gebruik dit alleen voor je accountstand of een clip zonder gekoppelde export. Deze gegevens blijven los van je publicatietijdlijn.');
  const f=node('form',d);
  field(f,'title','Clipnaam','text',true).maxLength=90;
  const g=grid(f);
  for(const [key,label] of [['views','Views'],['followers',yt?'Abonnees in totaal':'Volgers in totaal'],['likes','Likes'],['comments','Reacties'],...(yt?[['shown','Weergegeven in feed'],['stayed','Bleef kijken (%)']]:[['saves','Opgeslagen'],['shares','Gedeeld']])]){
   const el=field(g,key,label,'number',key==='views');
   if(key==='stayed')el.max=100;else el.step=1;
  }
  if(!yt){
   const box=node('details',f);node('summary',box,'TikTok-ID en kijkersbehoud');
   box.open=!!r?.video;
   node('p',box,'Bij een video-ID zijn duur en alle interacties nodig. Een nieuwe meting vervangt de vorige stand in dit overzicht.');
   const extra=grid(box);
   field(extra,'video','Video-ID').pattern='[0-9]{15,22}';
   field(extra,'seconds','Duur in seconden','number');
   field(extra,'ownShares','Eigen shares','number').step=1;
   for(const t of [3,10])field(extra,'ret'+t,'Keek nog na '+t+' s (%)','number').max=100;
   field(extra,'comparable','Vergelijkbare clip in het archief','checkbox');
  }
  if(r)for(const [k,v] of Object.entries({...r,ret3:r.studio?.ret?.[3],ret10:r.studio?.ret?.[10]})){
   const el=f.elements.namedItem(k);
   if(!el||v==null)continue;
   if(el.type==='checkbox')el.checked=v;else el.value=v;
  }
  const note=node('p',f);note.setAttribute('role','status');
  const save=node('button',f,'Lokaal bewaren','evPrimary');save.type='submit';
  f.onsubmit=async e=>{
   e.preventDefault();save.disabled=true;
   const data={platform};
   for(const [k,v] of new FormData(f))if(v!=='')data[k]=k==='title'||k==='video'?v:k==='comparable'?true:Number(v);
   try{await post('/api/goals',data);d.close();done()}
   catch(err){note.textContent=err.message;save.disabled=false}
  };
 }
 window.cvGoals={goals,form,archiveSummary};
})();
