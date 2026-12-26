(()=>{
const box=$('#publishDialog'),cards=$('#accountCards'),msg=$('#accountMessage');
const send=(a,data={})=>post('/api/publishing/'+a,data);
const names={youtube:'YouTube',tiktok:'TikTok'};
const label=u=>u?[u.name,u.handle||u.id].join(' · '):'Geen account';
const avatar=u=>safeUrl(u?.avatar)?'<img width="40" height="40" referrerpolicy="no-referrer" alt="" src="'+safeUrl(u.avatar)+'">':'';
function showAccounts(items){
 cards.innerHTML=Object.entries(items).map(([p,c])=>{
  const g=p==='youtube';
  return `<article><h3>${names[p]}</h3>${avatar(c.profile)} <b>${esc(label(c.profile))}</b>
  <p>${esc(c.status)} · ${c.approved?'Toegang lokaal bevestigd, dienst beslist':'API-toegang onbevestigd'}</p>
  <p>Verleend: ${esc(c.granted?.join(', ')||'geen')}</p>
  <div class="actions" data-provider="${p}"><button data-op="start" ${c.approved?'':'disabled'}>${c.profile?'Opnieuw koppelen':'Koppelen'}</button>
  ${g&&c.approved?'<button data-op="planning">Koppelen met planningsbeheer (youtube.force-ssl)</button>':''}
  ${c.profile?'<button data-op="check">Verbinding testen</button><button data-op="disconnect">Ontkoppelen</button>':''}</div>
  <details><summary>Registratie en configuratie</summary>
  <ol><li>${g?'Activeer YouTube Data API v3 in Google Cloud. Stel het OAuth-toestemmingsscherm en eventuele testgebruikers in. Maak een OAuth-client voor desktop. Controleer verificatie en quota. Controleer audit en eventuele privébeperkingen. Openbare plaatsing blijft afhankelijk van toegang en beleid.':'Registreer een desktop-app in TikTok for Developers met Login Kit en Content Posting API. Registreer de redirect en vraag goedkeuring voor inboxoverdracht. Direct Post is uitgeschakeld voor deze persoonlijke studio.'}</li>
  <li>Desktop-callback <code>${esc(c.redirect)}</code> <button type="button" data-copy-callback="${esc(c.redirect)}">Callback kopiëren</button><br>Benodigde rechten: ${esc(c.required.join(', '))}</li>
  <li>Sluit de studio zodra taken klaar zijn. Voer vanuit de projectmap in Windows PowerShell <code>node scripts/setup-account.js ${p}</code> uit en vul de clientgegevens lokaal in. Dit vervangt een eventuele koppeling. Bevestig toegang alleen als die is toegestaan. Windows versleutelt de gegevens voor je eigen gebruiker.</li>
  <li>Start de studio, kies Koppelen en selecteer je account. Kies daarna Accounts vernieuwen en Verbinding testen. ${g?'':'Controleer of user.info.basic en video.upload allebei onder Verleend staan.'}</li></ol></details></article>`;
 }).join('');
}
async function refresh(){try{showAccounts(await send('accounts'));msg.textContent=''}catch(e){msg.textContent=e.message}}
$('#refreshAccounts').onclick=refresh;
cards.onclick=async e=>{
 const callback=e.target.dataset.copyCallback;
 if(callback){
  try{await navigator.clipboard.writeText(callback);msg.textContent='Desktop-callback gekopieerd.'}
  catch{msg.textContent='Selecteer en kopieer de desktop-callback uit de instructies.'}
  return;
 }
 const op=e.target.dataset.op;if(!op)return;
 const p=e.target.closest('[data-provider]').dataset.provider;
 if(op==='disconnect'&&!confirm('Koppeling verwijderen en actieve overdracht voor deze dienst stoppen?'))return;
 try{
  const result=await send(op==='planning'?'start':op,{p,planning:op==='planning'});
  if(op==='start'||op==='planning'){location.assign(result.url);return}
  showAccounts(result);msg.textContent=op==='check'?names[p]+' · verbinding en account gecontroleerd.':'';
 }catch(e){await refresh();msg.textContent=names[p]+' · '+e.message}
};
function settings(){if(location.hash==='#settings'&&!$('#connections').hidden)refresh()}
window.addEventListener('hashchange',settings);settings();
})();
