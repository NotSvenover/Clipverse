// Setups that look ordinary in isolation can turn into a joke in the reply.
function contrasts(rows,creator,duration){
 const name=creator.trim().replace(/\s+live$/i,'').replace(/\+$/,'').split(' ')[0];
 const out=[];
 for(const [i,a] of rows.entries()){
  if(a.laugh||!a.text||!a.text.includes('?'))continue;
  const near=rows.slice(i+1,i+25).filter(x=>x.start<a.start+22);
  const laughter=near.find(x=>x.laugh);
  const reply=near.filter(x=>!x.laugh&&x.text);
  const said=reply.map(x=>x.text).join(' ');
  let last,hook,hookAccent,kind,prompt;
  const demand=reply.find(x=>/\b(?:i just want|just give me|i only want|leave me alone|can we just)\b/i.test(x.text));
  const question=s=>s.toLowerCase().replace(/^(?:um|uh|so|wait)\W+/,'').replace(/[^\w ]/g,'').trim();
  const echo=reply.find(x=>x.start>a.start+3&&x.start<a.start+10&&question(x.text)===question(a.text));
  if(/\b(?:picture|photo|selfie|autograph)\b/i.test(a.text)&&demand&&/\b(?:fan|streamer|meet you|love you|watch you)\b/i.test(said)){
   last=reply.find(x=>x.start>=demand.end&&x.start<demand.end+1&&/^(?:please|just)\b/i.test(x.text))||demand;
   kind='Onverwacht antwoord';
   hook='A fan asked for '+(/autograph/i.test(a.text)?'an autograph':'a photo');hookAccent=/autograph/i.test(a.text)?'fan autograph':'fan photo';
   prompt='Would you still ask for a photo?';
  }else if(echo&&a.text.length<=32&&/\b(?:good|fine|great|okay|well|yes|no|yeah|thanks)\b/i.test(reply[0]?.text)&&question(a.text).split(' ').length>=3&&laughter&&Math.abs(echo.start-laughter.start)<3){
   last=reply.find(x=>x.start>=echo.end&&x.end<echo.end+3&&question(x.text)===question(a.text))||echo;
   kind='Herhaalde vraag';hook=name+' opened with “'+a.text.replace(/^(?:um|uh|so|wait)\W+/i,'')+'”';hookAccent=name;
   prompt='What would you have asked instead?';
  }else if(/\b(?:why are you|why do you|why did you)\b/i.test(a.text)&&laughter&&laughter.start<a.start+11){
   const repeated=reply.filter(x=>x.start<laughter.start&&question(x.text).length>8);
   const phrase=repeated.find(x=>repeated.filter(y=>question(y.text)===question(x.text)).length>=3);
   if(!phrase)continue;
   last=laughter;kind='Tegenspraak';
   const subject=a.text.match(/\bwhy are you (\w+ing)\b/i)?.[1];
   hook=subject?'Apparently this isn’t '+subject.toLowerCase():name+' heard the same excuse three times';
   hookAccent=subject?.toLowerCase()||'same excuse';
   prompt=subject?'Does this count as '+subject.toLowerCase()+'?':'Would you believe that excuse?';
  }else continue;
  const start=Math.max(0,a.start-.12);
  const next=rows[rows.indexOf(last)+1];
  const end=Math.min(duration,last.end+(last.laugh?1.35:.32),next?.start??Infinity);
  const captions=[a,...reply.filter(x=>x.start<last.end)];
  if(end-start<6||captions.length<3||captions.some((x,j)=>j&&x.start-captions[j-1].end>3.5)||
     /home address|phone number|sponsor|discount code|subscribe/i.test(said))continue;
  out.push({start,end,peak:last.start,captions,kind,hook,hookAccent,prompt,dialogueContrast:true});
 }
 return out;
}
module.exports={contrasts};
