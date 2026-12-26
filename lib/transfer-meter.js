'use strict';

// An extractor can return an HTTP error mentioning an offline channel.
// Only treat a known broadcaster-offline message as a successful probe.
function sourceFailure(error) {
  const message = String(error?.message||'').replace(/^ERROR:\s*\[[^\]]+\]\s*[\w-]+:\s*/i,'');
  if (/HTTP Error 429|too many requests|rate limit/i.test(message)) return 'CLIPVERSE_RATE';
  if (/login|log in|sign in|premium|subscriber|private|DRM|not available in your country|members.only|HTTP Error 40[13]/i.test(message)) return 'CLIPVERSE_ACCESS';
  if (/timed? ?out|duurde te lang/i.test(message)) return 'CLIPVERSE_TIMEOUT';
  if (/connection|network|DNS|unable to download|HTTP Error 5\d\d|remote end closed|unreachable|getaddrinfo/i.test(message)) return 'CLIPVERSE_NETWORK';
  if (/\bis (?:currently )?offline\b|not (?:currently )?live\b|scheduled|will begin/i.test(message)) return 'offline';
}

// Each audio/video stream has a separate cumulative byte count. A retry can
// reset that count. Ignore repeats and incomplete lines from the log poller.
function downloadMeter(received, progress) {
  const counts = new Map();
  let pending = '';
  return chunk=>{
    const lines = (pending+chunk).split(/\r?\n/);
    pending = lines.pop().slice(-1024);
    let percent;
    for (const line of lines) {
      const match = line.match(/^CLIPVERSE:\s*([^|]*)\|(\d+|NA)\|(.+)$/);
      if (!match) continue;
      const [,value,size,key] = match;
      const bytes = Number(size);
      if (Number.isSafeInteger(bytes)) {
        const last = counts.get(key)||0;
        if (bytes!==last) received(bytes<last?bytes:bytes-last);
        counts.set(key,bytes);
      }
      if (/^[\d.]+%$/.test(value) && Number.isFinite(parseFloat(value))) percent = parseFloat(value);
    }
    if (percent!==undefined) progress?.(percent);
  };
}
module.exports = {sourceFailure,downloadMeter};
