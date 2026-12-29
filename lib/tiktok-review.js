'use strict';
// A local editorial decision, never a claim about a platform moderation result.
const crypto=require('node:crypto');
const choices={
 unknown:'Nog te beoordelen',
 own:'Eigen opnames of eigen stream',
 comparison:'Vergelijking met nieuwe context',
 commentary:'Eigen uitleg of analyse',
 surface:'Alleen geknipt, opgemaakt of ondertiteld'
};
const platformChecks={
 unknown:'Nog niet bekeken',
 unavailable:'Niet aangeboden in TikTok Studio',
 clear:'Geen waarschuwing gezien bij deze versie',
 warning:'TikTok geeft een waarschuwing'
};
const hash=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
function binding(c,source,related,draft){
 const notices=related.filter(r=>r.restriction).map(r=>[r.video,r.restriction]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])));
 return hash([c.id,c.revision,c.export.file,c.export.artifact||'',c.sourceId,source?.platform,
  source?.attributionUrl||source?.originalUrl,source?.creator,!!source?.watermarkParent,
  draft||'',notices]);
}
function suggestion(c,protect){
 const layers=(c.layers||[]).filter(r=>r.enabled&&r.kind==='text'&&r.id?.startsWith('story-'));
 if(protect||c.sensitive||!c.storyEdit?.cuts||c.revision!==1)return null;
 // Review the actual turn in playback time. Text is neither required
 // for a story cut nor proof of an original contribution.
 if(c.storyEdit.version===2){
  const {reason,turnAt,turnDuration}=c.storyEdit;
  if(!reason||!Number.isFinite(turnAt)||!Number.isFinite(turnDuration)||turnAt<0||turnDuration<=0)return null;
  return {note:reason,start:turnAt,end:turnAt+turnDuration};
 }
 if(layers.length<2)return null;
 const layer=layers.at(-1);
 return {note:c.storyEdit.reason,start:layer.at,end:layer.at+layer.duration};
}
function verdict(row){
 if(!row)return 'Controleer eerst de actuele export voor TikTok.';
 const checks=new Map(row.items.map(item=>[item.id,item]));
 const check=checks.get('feed')?.platformCheck;
 if(check==='warning')return 'TikTok geeft een waarschuwing. Bekijk de reden en heroverweeg de montage.';
 if(row.items.some(item=>item.state==='concern'))return 'Los eerst de gemarkeerde problemen in de exportcontrole op.';
 const proof=checks.get('contribution');
 if(proof?.basis==='surface')return 'Alleen geknipt of opgemaakt. Voeg eigen uitleg toe of laat met een vergelijking iets nieuws zien.';
 if(!['own','comparison','commentary'].includes(proof?.basis)||proof.state!=='checked'||!proof.note?.trim())
  return 'Leg de eigen bijdrage vast bij Export controleren → TikTok.';
 if(proof.basis!=='own'&&!(Number.isFinite(proof.start)&&proof.start>=0&&proof.end>proof.start))
  return 'Markeer waar de vergelijking of uitleg in de export staat.';
 if(!['unavailable','clear'].includes(check))return 'Kijk bij Voor jou of TikTok Studio Content Check Lite aanbiedt.';
 const labels={rights:'Bron en toestemming',feed:'Voor jou',overlay:'Logo’s en beeldkwaliteit',disclosure:'AI-muziek en label'};
 if(row.privateReview)labels.context='Gevoelige context';
 for(const item of row.findings||[])if(['audio','captions','ending','context','opening'].includes(item.check))
  labels[item.check]=({audio:'Geluid',captions:'Tekst en uitsnede',ending:'Verhaal en einde',context:'Gevoelige context',opening:'Opening'})[item.check];
 for(const [id,label] of Object.entries(labels))if(checks.get(id)?.state!=='checked')
  return 'Controleer nog ‘'+label+'’ bij Export controleren → TikTok.';
 return '';
}
function requireReview(records,c,digest,expected){
 const row=records.filter(r=>r.platform==='tiktok'&&r.clipId===c.id).reverse().sort((a,b)=>b.created.localeCompare(a.created))[0];
 const message=row&&(row.hash!==digest||row.revision!==c.revision||row.tiktokBinding!==expected)?
  'Export, herkomst, TikTok-tekst of eerdere meldingen gewijzigd. Controleer deze versie opnieuw.':verdict(row);
 if(message)throw Object.assign(Error(message),{safe:message});
}
module.exports={platformChecks,choices,binding,suggestion,verdict,requireReview};
