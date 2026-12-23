(()=>{
 const root=$('#growth');
 const fmt=n=>n==null?'—':n.toLocaleString('nl-NL');
 function draw(rows,learning){
  const summary=learning?.engagement;
  root.replaceChildren();
  for(const platform of ['tiktok','youtube']){
   const yt=platform==='youtube',name=yt?'YouTube Shorts':'TikTok',audience=yt?'Abonnees':'Volgers';
   const list=rows.filter(r=>r.platform===platform);
   const followers=list.find(r=>r.followers!=null)?.followers;
   const best=list.reduce((top,r)=>!top||r.views>top.views?r:top,null);
   const bar=(label,n,target)=>'<div class="heading"><b>'+label+'</b><span>'+fmt(n)+' / '+fmt(target)+'</span></div><progress aria-label="'+label+'" value="'+(n??0)+'" max="'+target+'"></progress>';
   const panel=document.createElement('section');panel.className='panel';
   panel.innerHTML='<h2>'+name+'</h2>'+bar(audience,followers,yt?50:100)+bar('Meeste views op één clip',best?.views,yt&&best?.views>=2000?3000:yt?2000:5001)+
    (yt?'<small>2.000 views als eerste stap, daarna 3.000. Extra doel van 200 likes op één Short.</small>':'<small>Doel bereikt vanaf 5.001 views op één TikTok.</small>')+
    '<p>'+fmt(list.filter(r=>r.video).length)+' clips met meetgegevens · laatste meting '+(list.length?new Date(list[0].at).toLocaleString('nl-NL'):'—')+'</p>'+
    (yt?'<p>'+list.filter(r=>r.video&&r.views===0).length+' Shorts met 0 views. Controleer eerst vertoningen in de Shorts-feed.</p>':
      summary?'<p>Mediane interacties per 1.000 views<br>Onder 20 s · '+fmt(summary.rates[0]==null?null:+summary.rates[0].toFixed(1))+' ('+summary.counts[0]+' clips)<br>Vanaf 20 s · '+fmt(summary.rates[1]==null?null:+summary.rates[1].toFixed(1))+' ('+summary.counts[1]+' clips)</p><small>'+(
       summary.preferred?'Selectie geeft één extra punt aan clips '+(summary.preferred==='long'?'vanaf 20 s':'onder 20 s')+'. De montage blijft even lang.':'Geen scoreverschil.')+
       ' Alleen vergelijkbare TikToks vanaf 300 views. Likes, reacties, opgeslagen en gedeeld tellen mee.</small>':'')+
    '<details><summary>Cijfers toevoegen</summary><form><label>Clipnaam<input name="title" maxlength="90" required></label>'+
    [['views','Views'],['followers',audience],['likes','Likes'],['comments','Reacties'],...(yt?[]:[['saves','Opgeslagen'],['shares','Gedeeld']]),...(yt?[['shown','Getoond in feed'],['stayed','Bleef kijken (%)']]:[])].map(([key,label])=>'<label>'+label+'<input type="number" min="0" name="'+key+'" '+(key==='views'?'required':key==='stayed'?'max="100" step="any"':'')+'></label>').join('')+
    '<button class="primary">Meting bewaren</button></form></details><p role="status"></p>'+
    (yt?'<p><a href="https://studio.youtube.com/" target="_blank" rel="noopener">YouTube Studio ↗</a> · Controleer per Short de beperkingen en hoeveel mensen hem in de feed zagen. Vergelijk na 24 en 48 uur hoeveel mensen bleven kijken.</p>':'')+
    list.map((r,i)=>(i===6?'<details><summary>Alle oudere metingen</summary>':'')+'<article><b>'+esc(r.title)+'</b><small>'+new Date(r.at).toLocaleDateString('nl-NL')+' · '+fmt(r.views)+' views · '+fmt(r.likes)+' likes · '+fmt(r.comments)+' reacties</small>'+
     (r.likes!=null&&r.views?'<small>'+fmt(+(100*r.likes/r.views).toFixed(2))+'% likes'+(r.views<300?' · kleine steekproef':'')+'</small>':'')+
     (r.shares!=null||r.saves!=null?'<small>'+fmt(r.shares)+' gedeeld · '+fmt(r.saves)+' opgeslagen</small>':'')+
     (r.shown!=null||r.stayed!=null?'<small>Getoond in feed '+fmt(r.shown)+' · Bleef kijken '+fmt(r.stayed)+'%</small>':'')+'</article>').join('')+(list.length>6?'</details>':'');
   panel.querySelector('form').onsubmit=async e=>{
    e.preventDefault();const form=e.currentTarget,button=form.querySelector('button');
    const data={platform};
    for(const [k,v] of new FormData(form))if(v!=='')data[k]=k==='title'?v:Number(v);
    button.disabled=true;
    try{draw(await post('/api/goals',data),learning)}
    catch(err){panel.querySelector('[role=status]').textContent=err.message;button.disabled=false}
   };
   root.append(panel);
  }
 }
 async function load(){
  if(location.hash!=='#insights'||root.querySelector('form'))return;
  try{draw(await api('/api/goals'),await api('/api/learning').catch(()=>null))}catch{root.textContent='Herstart de studio om je doelen te laden.'}
 }
 window.addEventListener('hashchange',load);load();
})();
