(() => {
  const keys = new Set(['cv.profiles.1','cv.logoProfiles.1','cv-week','clipverse.library.v1','clipverse.navigation.collapsed']);
  const allowed = key => keys.has(key) || /^clipverse-editor:[\w-]+:[\w-]+$/.test(key);
  const note = document.querySelector('#transferStatus');
  document.querySelector('#transferSave').onclick = () => {
    const items = Object.keys(localStorage).filter(allowed).map(k => [k,localStorage.getItem(k)]);
    if (!items.length) {note.textContent = 'Geen extra browsergegevens gevonden.'; return;}
    const link = document.createElement('a');
    link.download = 'Clipverse-overdracht.json';
    link.href = URL.createObjectURL(new Blob([JSON.stringify({version:1,items})],{type:'application/json'}));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href),30000);
    note.textContent = 'Open dit bestand in de app onder Instellingen → Overdracht.';
  };
  document.querySelector('#transferOpen').onchange = async e => {
    const added = [];
    try {
      const file = e.target.files[0];
      if (!file) return;
      if (file.size > 32000000) throw Error();
      const {version,items} = JSON.parse(await file.text());
      if (version !== 1 || !Array.isArray(items)) throw Error();
      for (const [k,v] of items) {
        if (typeof k !== 'string' || !allowed(k) || typeof v !== 'string') throw Error();
        JSON.parse(v);
        if (localStorage.getItem(k) !== null) continue;
        localStorage.setItem(k,v);
        added.push(k);
      }
      note.textContent = added.length + ' onderdelen toegevoegd. Bestaande waarden behouden. Heropen de app om ze te laden.';
    } catch {
      added.forEach(k => localStorage.removeItem(k));
      note.textContent = 'Import mislukt. Controleer het bestand en de vrije ruimte.';
    } finally {e.target.value = '';}
  };
})();
