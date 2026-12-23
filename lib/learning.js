// Compare like with like. YouTube average viewed may exceed 100% on loops.
// TikTok completion is the percentage reaching the end, a different measure.
function validate(row){
 const {platform,video,views,percent}=row||{};
 if(typeof video!=='string'||!(platform==='youtube'?/^[\w-]{11}$/.test(video):
    platform==='tiktok'&&/^\d{15,22}$/.test(video))||
    !Number.isSafeInteger(views)||views<0||!Number.isFinite(percent)||percent<0||
    percent>(platform==='youtube'?1000:100))throw Error('Controleer video-ID, weergaven en percentage.');
 return {platform,video,views,percent,id:'metric:'+platform+':'+video};
}
function build(history,rows=[],social=[]){
 const engagement=require('./social-results').feedback(social);
 const clips=new Map(history.filter(c=>!c.trashedAt).map(c=>[c.id,c]));
 const groups=new Map();
 for(const r of rows){
  const c=clips.get(r.clipId);
  if(!c||r.views<100||!r.seconds)continue;
  const key=r.platform+':'+r.clipId;
  groups.set(key,r);
 }
 const mean=a=>a.reduce((s,r)=>s+Math.min(120,r.percent),0)/a.length;
 const bucket=s=>s<16?0:s<30?1:2;
 const weights=[];
 for(const platform of ['youtube','tiktok']){
  const data=[...groups.values()].filter(r=>r.platform===platform);
  for(const key of [r=>bucket(r.seconds),r=>r.laugh]){
   for(const value of new Set(data.map(key))){
    const same=data.filter(r=>key(r)===value),other=data.filter(r=>key(r)!==value);
    if(same.length<3||other.length<3)continue;
    weights.push({platform,key,value,points:Math.max(-2,Math.min(2,(mean(same)-mean(other))/8))});
   }
  }
 }
 const score=(seconds,laugh,lines,start)=>{
  const matches=weights.filter(w=>w.key({seconds,laugh})===w.value);
  const retention=matches.length?Math.round(2*matches.reduce((s,m)=>s+m.points,0)/matches.length):0;
  // Only rank existing cuts. Never change the edit to cross a length boundary.
  const bonus=engagement.preferred===(seconds>=20?'long':'short')?1:0;
  const opening=require('./social-results').openingBonus(lines,start,engagement.pressure);
  return Math.max(-4,Math.min(4,retention+bonus+opening));
 };
 score.samples=groups.size;
 score.engagement=engagement;
 score.active=weights.length>0||engagement.pressure>0||!!engagement.preferred;
 return score;
}
// Local reports are private and are never served as static assets.
// Fingerprint each input so a restart never replays old numbers over manual edits.
function importFiles(folder,{get,save,db}){
 const fs=require('node:fs'),path=require('node:path');
 if(!fs.existsSync(folder))return;
 for(const name of fs.readdirSync(folder).filter(n=>/\.csv$/i.test(n)).sort()){
  try{
   const file=path.join(folder,name),stat=fs.lstatSync(file);
   if(!stat.isFile()||stat.size>2e6)continue;
   const body=fs.readFileSync(file,'utf8');
   const id='import:'+require('node:crypto').createHash('sha256').update(body).digest('hex');
   if(get(id,'metric-import'))continue;
   const rows=require('../public/learning').reportRows(body).map(validate);
   if(!rows.length||rows.length>500||new Set(rows.map(r=>r.id)).size!==rows.length)throw Error();
   db.exec('BEGIN');
   try{
    for(const row of rows)save('metric',{...get(row.id,'metric'),...row});
    save('metric-import',{id});db.exec('COMMIT');
   }catch(error){db.exec('ROLLBACK');throw error}
  }catch{console.warn('Ongeldig kijkcijferrapport overgeslagen. Controleer de CSV in data/learning.')}
 }
}
// Match only an exact platform + publication ID. Preserve explicit unlinks.
function linkReports(metrics,calendar,history){
 const clips=new Map(history.map(c=>[c.id,c]));
 return metrics.map(r=>{
  if(r.clipId||r.unlinked)return r;
  const matches=calendar.filter(x=>x.platform?.toLowerCase()===r.platform&&x.videoId===r.video&&x.clip&&x.status==='studio');
  if(matches.length!==1)return r;
  const c=clips.get(matches[0].clip);
  if(!c||c.trashedAt||!c.export?.media?.duration||c.export.revision!==c.revision)return r;
  return {...r,clipId:c.id,seconds:c.export.media.duration,laugh:!!c.components?.laughter,revision:c.revision,fromCalendar:true};
 });
}
function reports(DATA,history,rows){
 try{
  const path=require('node:path').join(DATA,'calendar.json');
  const data=JSON.parse(require('node:fs').readFileSync(path,'utf8').replace(/^\uFEFF/,''));
  return linkReports(rows,data.rows,history);
 }catch{return rows}
}
function register(app,{all,get,save,db,DATA}){
 importFiles(require('node:path').join(DATA,'learning'),{get,save,db});
 const result=()=>{
  const history=all('clip'),rows=reports(DATA,history,all('metric')),model=build(history,rows,require('./social-results').snapshot(DATA,all('growth')));
  return {rows,engagement:model.engagement,samples:model.samples,active:model.active};
 };
 app.get('/api/learning',(req,res)=>res.json(result()));
 app.post('/api/learning',(req,res)=>{
  const {rows}=req.body||{};
  if(!req.is('application/json')||!Array.isArray(rows)||!rows.length||rows.length>500)return res.sendStatus(400);
  try{
   const seen=new Set();
   const updates=rows.map(input=>{
    const row=validate(input);
    if(seen.has(row.id))throw Error('Dubbele video-ID in bestand.');
    seen.add(row.id);
    const old=get(row.id,'metric');
    if(input.clipId===undefined&&old)return {...old,...row};
    if(input.clipId!==undefined&&!input.clipId)row.unlinked=true;
    if(input.clipId){
     const c=get(input.clipId,'clip');
     if(!c?.export?.media?.duration||c.trashedAt||c.export.revision!==c.revision)throw Error('Exporteer de clip eerst.');
     if(old?.clipId&&old.clipId!==c.id)throw Error('Deze video hoort al bij een andere clip. Ontkoppel die eerst.');
     Object.assign(row,{clipId:c.id,seconds:c.export.media.duration,laugh:!!c.components?.laughter,revision:c.revision});
    }
    return row;
   });
   db.exec('BEGIN');
   try{for(const r of updates)save('metric',r);db.exec('COMMIT')}
   catch{db.exec('ROLLBACK');throw Error('Opslaan mislukt.')}
   res.json(result());
  }catch(e){res.status(400).json({error:e.message})}
 });
}
module.exports={build,validate,register,importFiles,linkReports,reports};
