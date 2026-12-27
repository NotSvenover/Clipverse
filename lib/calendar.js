const fs=require('node:fs');
const path=require('node:path');
const T=require('../public/plan-time');
const calendar=require('../public/calendar-summary');
const playback=require('./verified-playback');
function validate(row,body,now=Date.now()){
 const {local,title,text,tags,privacy,comments,category,action}=body;
 if(!calendar.canPropose(row,now))throw Error('Controleer eerst de actuele planning. Voor dit item kun je geen wijziging voorstellen.');
 if(!['change','cancel'].includes(action))throw Error('Kies een actie.');
 if(action==='cancel')return {action};
 const at=T.resolve(local,body.offset,now);
 const platform=calendar.platform(row.platform),yt=platform==='YouTube';
 // A native Reel confirmation often lacks the settings and external id.
 // A local proposal is limited to the time and caption actually entered.
 if(platform==='Instagram'){
  if(typeof text!=='string'||text.length>2200)throw Error('Controleer het bijschrift.');
  return {action,at:new Date(at).toISOString(),...(row.text==null&&!text?{}:{text})};
 }
 if(typeof text!=='string'||text.length>(yt?5000:2200)||(!yt&&!text.trim()))throw Error('Controleer de tekst.');
 if(yt&&(typeof title!=='string'||!title.trim()||title.length>100||typeof tags!=='string'||tags.length>500||!/^\d{1,3}$/.test(String(category))))throw Error('Controleer titel, categorie en tags.');
 if(!['public','private',...(yt?['unlisted']:[])].includes(privacy))throw Error('Controleer zichtbaarheid.');
 if(!yt&&typeof comments!=='boolean')throw Error('Controleer reacties.');
 return {action,at:new Date(at).toISOString(),text,privacy,...(yt?{title,tags,category:Number(category)}:{comments})};
}
// A direct Studio import may have no project in this database. Use the
// approved file receipt from the local calendar snapshot, never a request path.
// No media indexing, file reads or outgoing connections while listing rows.
function localReceipt(row,root){
 return row?.id&&playback.receipt(root,row.localCopy);
}
// Match only the approved local copy of a Studio post. It is not proof
// of an editable project or of what a platform might have transcoded.
function receiptKey(row,receipt){
 return require('node:crypto').createHash('sha256')
  .update(JSON.stringify([row.id,row.platform,row.status,row.videoId,row.at,receipt.sha256,receipt.size])).digest('hex');
}
function indexCopies(rows,root){
 const ids=new Map(),posts=new Map();
 for(const r of rows){
  if(!r?.id)continue;
  ids.set(r.id,ids.has(r.id)?null:r);
  if(!r.videoId||r.status!=='studio'||!['TikTok','YouTube'].includes(r.platform))continue;
  const key=r.platform.toLowerCase()+':'+r.videoId;
  posts.set(key,posts.has(key)?null:r);
 }
 return post=>{
  if(!post.withoutExport)return;
  const row=posts.get(post.platform+':'+post.video);
  if(!row||ids.get(row.id)!==row||Date.parse(row.at)!==Date.parse(post.publishedAt))return;
  const copy=localReceipt(row,root);
  if(copy)return {id:row.id,proof:receiptKey(row,copy)};
 };
}
function linkedCopies(DATA,root){
 if(root)try{
  const {rows}=JSON.parse(fs.readFileSync(path.join(DATA,'calendar.json'),'utf8'));
  if(Array.isArray(rows))return indexCopies(rows,root);
 }catch{}
 return ()=>undefined;
}
function register(app,{DATA,get,save,desktopRoot}){
 const file=path.join(DATA,'calendar.json');
 const snapshot=()=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{rows:[],checkedAt:null};
 const play=playback.player();
 function read(){
  const data=snapshot(),records=data.rows.filter(row=>row&&typeof row==='object');
  const ids=new Set(),duplicates=new Set();
  for(const row of records){
   if(ids.has(row.id))duplicates.add(row.id);
   ids.add(row.id);
  }
  const rows=calendar.distinct(records);
  const trial={},tiktokTrial={};
  for(const row of rows){
   if(!['TikTok','YouTube'].includes(row.platform)||!Number.isFinite(Date.parse(row.at)))continue;
   const day=T.local(Date.parse(row.at)).slice(0,10);
   tiktokTrial[day]??=require('./shorts-trial').trial(rows,day,'TikTok');
   trial[day]??=require('./shorts-trial').trial(rows,day);
  }
  return {...data,trial,tiktokTrial,rows:rows.map(row=>{
   const {localCopy,...visible}=row;
   if(!row.id||duplicates.has(row.id))return {...visible,ambiguous:true,hasLocalCopy:false,edit:null};
   return {...visible,hasLocalCopy:!!localReceipt(row,desktopRoot),edit:get('calendar:'+row.id,'calendarEdit')};
  })};
 }
 app.get('/api/calendar/:id/preview',(req,res)=>
  play(req,res,()=>{
   const rows=snapshot().rows;
   const matches=rows.filter(r=>r?.id===req.params.id);
   if(matches.length!==1)return;
   const row=matches[0];
   if(req.query?.proof!==undefined){
    const checked=row&&indexCopies(rows,desktopRoot)({withoutExport:true,platform:row.platform?.toLowerCase(),video:row.videoId,publishedAt:row.at});
    if(!checked||checked.proof!==req.query.proof)return;
   }
   return localReceipt(row,desktopRoot);
  }));
 app.get('/api/calendar',(req,res)=>res.set('Cache-Control','no-store').json(read()));
 app.post('/api/calendar/edit',(req,res)=>{
  try{
   if(!req.is('application/json'))throw Error('JSON vereist.');
   const b=req.body,data=read(),row=data.rows.find(r=>r.id===b.id);
   if(!row||row.ambiguous||data.checkedAt!==b.checkedAt||(row.edit?.version||0)!==b.version)return res.status(409).json({error:'Planning is gewijzigd. Lees opnieuw in.'});
   const changes=b.action==='reset'?null:validate(row,b);
   const item={id:'calendar:'+row.id,version:b.version+1,source:data.checkedAt,changes};
   save('calendarEdit',item);
   res.json(item);
  }catch(e){res.status(400).json({error:e.message})}
 });
}
module.exports={register,validate,linkedCopies};
