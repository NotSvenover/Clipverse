const fs = require('node:fs/promises');
const path = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');

// Only disposable work directories. Never remove a source or a staged library purge.
async function clearWork(parent, dir, remove = fs.rm, warn = console.warn) {
  const target = path.resolve(dir);
  if (path.dirname(target) !== path.resolve(parent) ||
      !/^(?:render-[a-zA-Z0-9]{6}|import-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/.test(path.basename(target))) {
    throw Error('Ongeldige tijdelijke werkmap.');
  }
  for (let attempt = 0; ; attempt++) {
    try {
      await remove(target, {recursive: true, force: true});
      return true;
    } catch (error) {
      if (attempt < 3 && ['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY'].includes(error.code)) {
        await delay(80 * (attempt + 1));
        continue;
      }
      warn('Clipverse kon de tijdelijke map niet opruimen.', path.basename(target), error.code);
      return false;
    }
  }
}

function importError(error) {
  if (!/sign in to confirm|confirm you.re not a bot|confirm you.re not a robot|HTTP (?:Error )?429\b/i.test(error.message)) return error;
  return Object.assign(Error('YouTube vraagt om verificatie of beperkt de aanvragen. Clipverse gebruikt een eigen verbinding. Wacht minstens 30 seconden of kies een eigen videobestand.'), {
    code: 'YOUTUBE_VERIFICATION'
  });
}

function ffmpegFailure(code, log, size, limit) {
  if (size > limit) return Error('FFmpeg overschreed de uitvoerlimiet van ' + limit + ' bytes. Kies een korter fragment.');
  return Error(log.trim().slice(-3000) || 'FFmpeg stopte onverwacht (exit ' + code + '). Probeer de bewerking opnieuw met een korter fragment.');
}

module.exports = {clearWork, importError, ffmpegFailure};
