'use strict';
function looping(text){
 const words=String(text).toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
 return words.length>=7&&new Set(words).size<=words.length/4;
}
function cleanCues(captions){
 return captions.filter(c=>!looping(c.text));
}
function streamerTitle(captions,start,end){
 const lines=cleanCues(captions).filter(c=>c.start>=start-.25&&c.end<=end+.25&&c.quality!==null&&!(c.quality<.8))
  .map(c=>c.text.trim().replace(/\s+/g,' '))
  .filter(t=>t.length>=12&&t.length<=48&&/^[^.!?…]+[?!\.]$/u.test(t)&&new Set(t.toLowerCase().split(' ')).size>=3);
 return lines.find(t=>t.endsWith('?'))||lines.find(t=>t.endsWith('!'))||lines[0]||'';
}
module.exports={cleanCues,streamerTitle};
