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
    let sample,percent;
    for (const line of lines) {
      const match = line.match(/^CLIPVERSE:\s*([^|]*)\|(\d+|NA)\|([^|]+)(?:\|(\d+|NA)\|([^|]*)\|([^|]*))?$/);
      if (!match) continue;
      const [,value,size,key,length,video,audio] = match;
      const bytes = Number(size), total = Number(length);
      if (Number.isSafeInteger(bytes)) {
        const last = counts.get(key)||0;
        if (bytes!==last) received(bytes<last?bytes:bytes-last);
        counts.set(key,bytes);
      }
      const known = codec=>codec && !['none','NA'].includes(codec);
      const part = video==='none'&&known(audio)?'audio':audio==='none'&&known(video)?'video':undefined;
      sample={key,part,bytes:Number.isSafeInteger(bytes)?bytes:undefined,
        total:Number.isSafeInteger(total)&&total>0&&total>=bytes?total:undefined};
      percent = /^\d+(?:\.\d+)?%$/.test(value)?Math.min(100,parseFloat(value)):undefined;
    }
    if (sample&&(percent!==undefined||sample.bytes!==undefined)) progress?.(percent,sample);
  };
}

// A shared download owns one clock. Retrying, resuming a partial file or
// switching tracks must never count already stored bytes as new throughput.
function transferClock(now=Date.now) {
  let previous,points=[];
  return (percent,{key,part,bytes,total}={})=>{
    const at=now();
    if (!Number.isFinite(percent)&&!Number.isFinite(bytes)) return;
    const same=previous&&key===previous.key;
    if (same&&(Number.isFinite(bytes)?bytes===previous.bytes:percent===previous.percent)) return;
    if (!same||bytes<previous.bytes||at<previous.at||at-previous.at>15000) points=[];
    previous={key,bytes,percent,at};
    const transfer={at,part};
    let progress=percent;
    if (Number.isFinite(bytes)) {
      if (total>0) progress=Math.min(100,100*bytes/total);
      points.push({bytes,at});
      while (points.length>16||points[0].at<at-30000) points.shift();
      const elapsed=at-points[0].at, delta=bytes-points[0].bytes;
      if (elapsed>=4000&&delta>0&&progress!==100) {
        transfer.bytesPerSecond=Math.round(delta*1000/elapsed);
        if (total>bytes&&transfer.bytesPerSecond>0)
          transfer.etaSeconds=Math.ceil((total-bytes)/transfer.bytesPerSecond);
      }
    }
    return {transfer,progress};
  };
}
module.exports = {sourceFailure,downloadMeter,transferClock};
