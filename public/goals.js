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
      summary?.retention?'<p>Automatische selectie · '+summary.retention.map((r,i)=>(i?10:3)+' s · '+fmt(r.value)+'% ('+r.n+' clips)').join(' · ')+'</p><small>Mediaan kijkersbehoud. '+fmt(summary.totals.shares)+' gedeeld · '+fmt(summary.totals.saves)+' opgeslagen · '+fmt(summary.totals.excluded)+' eigen shares buiten de score.</small><p>Per 1.000 weergaven · '+fmt(summary.comments?.perThousand??null)+' reacties · '+fmt(summary.followers?.perThousand??null)+' nieuwe volgers</p><small>Alleen vergelijkbare TikToks met beschikbare cijfers per video.</small><p>Mediane interacties per 1.000 views<br>Onder 20 s · '+fmt(summary.rates[0]==null?null:+summary.rates[0].toFixed(1))+' ('+summary.counts[0]+' clips)<br>Vanaf 20 s · '+fmt(summary.rates[1]==null?null:+summary.rates[1].toFixed(1))+' ('+summary.counts[1]+' clips)</p><small>'+(
       summary.preferred?'Selectie geeft één extra punt aan clips '+(summary.preferred==='long'?'vanaf 20 s':'onder 20 s')+'. De montage blijft even lang.':'Geen scoreverschil.')+
       ' Vanaf 300 views per vergelijkbare TikTok. Bereik telt beperkt mee. Opslaan en delen wegen elk vier keer zo zwaar als een like, reacties dubbel. De openingsscore past zich aan bij nieuwe metingen.</small>':'')+
    '<details><summary>Cijfers toevoegen</summary><form><label>Clipnaam<input name="title" maxlength="90" required></label>'+
    [['views','Views'],['followers',audience],['likes','Likes'],['comments','Reacties'],...(yt?[]:[['saves','Opgeslagen'],['shares','Gedeeld']]),...(yt?[['shown','Getoond in feed'],['stayed','Bleef kijken (%)']]:[])].map(([key,label])=>'<label>'+label+'<input type="number" min="0" name="'+key+'" '+(key==='views'?'required':key==='stayed'?'max="100" step="any"':'')+'></label>').join('')+
    (yt?'':'<details><summary>Gebruik voor automatische selectie</summary><small>Neem de totale cijfers uit TikTok Studio over. De nieuwste meting per video telt bij de volgende selectie.</small><label>Video-ID<input name="video" inputmode="numeric" pattern="[0-9]{15,22}"></label><label>Duur in seconden<input name="seconds" type="number" step="any" min="0"></label><label>Eigen shares<input name="ownShares" type="number" min="0"></label>'+[3,10].map(t=>'<label>Keek nog na '+t+' s (%)<input type="number" min="0" max="100" step="any" name="ret'+t+'"></label>').join('')+'<label><input type="checkbox" name="comparable" checked> Vergelijkbare clip</label></details>')+
    '<button class="primary">Meting bewaren</button></form></details><p role="status"></p>'+
    (yt?'<p><a href="https://studio.youtube.com/" target="_blank" rel="noopener">YouTube Studio ↗</a> · Controleer per Short de beperkingen en hoeveel mensen hem in de feed zagen. Vergelijk na 24 en 48 uur hoeveel mensen bleven kijken.</p>':'')+
    list.map((r,i)=>(i===6?'<details><summary>Alle oudere metingen</summary>':'')+'<article><b>'+esc(r.title)+'</b><small>'+new Date(r.at).toLocaleDateString('nl-NL')+' · '+fmt(r.views)+' views · '+fmt(r.likes)+' likes · '+fmt(r.comments)+' reacties</small>'+
     (r.likes!=null&&r.views?'<small>'+fmt(+(100*r.likes/r.views).toFixed(2))+'% likes'+(r.views<300?' · kleine steekproef':'')+'</small>':'')+
     (r.shares!=null||r.saves!=null?'<small>'+fmt(r.shares==null?null:Math.max(0,r.shares-(r.ownShares||0)))+' gedeeld'+(r.ownShares?' ('+fmt(r.ownShares)+' eigen uitgesloten)':'')+' · '+fmt(r.saves)+' opgeslagen</small>':'')+
     (r.studio?.ret?'<small>3 s · '+fmt(r.studio.ret[3])+'% &nbsp; 10 s · '+fmt(r.studio.ret[10])+'%</small><button type="button" data-measure="'+i+'">Cijfers bijwerken</button>':'')+
     (r.shown!=null||r.stayed!=null?'<small>Getoond in feed '+fmt(r.shown)+' · Bleef kijken '+fmt(r.stayed)+'%</small>':'')+'</article>').join('')+(list.length>6?'</details>':'');
   panel.querySelectorAll('[data-measure]').forEach(button=>button.onclick=()=>{
    const r=list[button.dataset.measure],form=panel.querySelector('form');
    form.reset();
    for(const [k,v] of Object.entries({...r,ret3:r.studio.ret[3],ret10:r.studio.ret[10]})){
     const field=form.elements.namedItem(k);
     if(!field||v==null)continue;
     if(field.type==='checkbox')field.checked=v;else field.value=v;
    }
    form.closest('details').open=true;form.querySelector('details').open=true;
    form.elements.views.focus();
   });
   panel.querySelector('form').onsubmit=async e=>{
    e.preventDefault();const form=e.currentTarget,button=form.querySelector('button');
    const data={platform};
    for(const [k,v] of new FormData(form))if(v!=='')data[k]=k==='title'||k==='video'?v:k==='comparable'?true:Number(v);
    button.disabled=true;
    try{draw(await post('/api/goals',data),await api('/api/learning'))}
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
