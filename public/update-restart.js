(() => {
 const button = document.querySelector('#updateRestart');
 const notice = document.querySelector('#restartNotice');
 const status = document.querySelector('#restartStatus');
 const cancel = document.querySelector('#cancelUpdateRestart');
 const retry = document.querySelector('#checkUpdateRestart');
 const endpoint = '/api/update-restart';
 let previous, timer, deadline, watching = false;

 function message(text) {
  notice.hidden = false;
  status.textContent = text;
 }
 async function request(body) {
  const options = {cache: 'no-store', signal: AbortSignal.timeout(3500)};
  if (body) Object.assign(options, {
   method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)
  });
  const response = await fetch(endpoint, options);
  if (!response.ok) throw Error(response.status === 404 ?
   'Deze serverversie ondersteunt de knop nog niet. Laat actieve taken afronden, sluit daarna het eigen CLIPVERSE-venster en open start-clipverse.cmd.' :
   (await response.json().catch(() => ({}))).error || 'De lokale studio reageert nog niet.');
  return response.json();
 }
 function finish(text) {
  clearTimeout(timer);
  watching = false;
  button.disabled = false;
  cancel.hidden = true;
  message(text);
 }
 async function watch() {
  if (!watching) return;
  try {
   const state = await request();
   if (!watching) return;
   if (state.installation === previous.installation && state.instance !== previous.instance &&
       state.available && state.phase !== 'restarting') {
    location.reload();
    return;
   }
   if (state.instance === previous.instance && state.phase === 'idle') {
    finish('Er staat geen herstart meer in de wachtrij. Gebruik de knop om het opnieuw te proberen.');
    return;
   }
   if (state.instance === previous.instance && state.phase === 'waiting') {
    deadline = undefined;
    cancel.hidden = false;
    const {work, monitors, publishing, due} = state.blockers;
    const reasons = [
     work && 'verwerking of een gepauzeerde taak in de wachtrij',
     monitors && `${monitors} actieve monitor(s)`,
     publishing && 'een account- of publicatietaak',
     due && 'een geplande inboxlevering'
    ].filter(Boolean);
    message(reasons.length ? 'Herstart wacht op ' + reasons.join(', ') +
     '. Gebruik de Wachtrij of Live volgen als je daar een taak wilt hervatten of stoppen.' :
     'Herstart aangevraagd. CLIPVERSE wacht tot de lopende verzoeken klaar zijn.');
   } else reconnect();
  } catch {
   if (watching) reconnect();
  }
  if (!watching) return;
  if (deadline && Date.now() >= deadline) {
   finish('Na 60 seconden is geen herstart bevestigd. Controleer het oorspronkelijke CLIPVERSE-venster. Als de launcher is afgesloten, open dan start-clipverse.cmd en kies daarna Verbinding controleren.');
   retry.hidden = false;
   return;
  }
  timer = setTimeout(watch, 1200);
 }
 function reconnect() {
  deadline ??= Date.now() + 60000;
  cancel.hidden = true;
  message('CLIPVERSE wordt opnieuw verbonden. Deze pagina ververst zodra de nieuwe server klaar is.');
 }
 button.onclick = async () => {
  if (!confirm('CLIPVERSE herstarten voor updates? Sla eerst wijzigingen op in alle open tabbladen. Actieve taken mogen aflopen. Dit tabblad ververst na de herstart.')) return;
  clearTimeout(timer);
  deadline = undefined;
  retry.hidden = true;
  button.disabled = true;
  message('Lokale launcher controleren…');
  try {
   previous = await request();
   if (!previous.available) throw Error('Start de studio met start-clipverse.cmd. Laat actieve taken eerst afronden voordat je de huidige studio sluit.');
  } catch (error) {
   finish(error.message);
   return;
  }
  try {
   await request({confirm: true});
  } catch {
   // A lost response can mean the server is already changing. Check health before sending again.
   reconnect();
  }
  watching = true;
  void watch();
 };
 cancel.onclick = async () => {
  cancel.disabled = true;
  try {
   await request({cancel: true});
   finish('Herstart geannuleerd.');
  } catch {
   message('Annulering is nog niet bevestigd. CLIPVERSE controleert de status opnieuw.');
  } finally { cancel.disabled = false; }
 };
 retry.onclick = () => {
  retry.hidden = true;
  button.disabled = true;
  watching = true;
  deadline = undefined;
  reconnect();
  void watch();
 };
})();
