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
 const identity=[row.id,calendar.platform(row.platform),row.status,row.videoId,row.postId,row.reelCode,row.account,
  row.at,row.plannedAt,row.publicationVerified,row.verifiedAt,receipt.rel,receipt.sha256,receipt.size];
 return require('node:crypto').createHash('sha256')
  .update(JSON.stringify(identity)).digest('hex');
}
function indexCopies(rows,root){
 const ids=new Map(),posts=new Map(),conflicts=new Set();
 function put(map,key,row){
  if(map.has(key)){conflicts.add(map.get(key).id);conflicts.add(row.id)}
  map.set(key,row);
 }
 for(const r of rows){
  if(!r)continue;
  if(r.id)put(ids,r.id,r);
  const p=calendar.platform(r.platform)?.toLowerCase();
  if(!p)continue;
  for(const field of ['videoId','postId','reelCode']){
   if(r[field])put(posts,p+':'+field+':'+r[field],r);
  }
 }
 const byId=id=>typeof id==='string'&&id&&!conflicts.has(id)?ids.get(id):undefined;
 function proof(row){
  if(!row||!byId(row.id))return;
  const p=calendar.platform(row.platform);
  const studio=row.status==='studio'&&row.publicationVerified==null&&typeof row.videoId==='string'&&
   (p==='TikTok'?/^\d{15,22}$/.test(row.videoId):p==='YouTube'&&/^[\w-]{11}$/.test(row.videoId));
  if(!calendar.published(row)&&!studio)return;
  const copy=localReceipt(row,root);
  if(copy)return {id:row.id,proof:receiptKey(row,copy)};
 }
 function find(post){
  if(post?.withoutExport!==true||post.clipId||post.stamp||post.revision!=null||typeof post.video!=='string')return;
  if(post.id!=null&&post.id!=='evidence:'+post.platform+':'+post.video)return;
  // A Meta post number and a public Reel shortcode are different identifiers.
  const reel=post.platform==='instagram';
  const row=posts.get(post.platform+':'+(reel?'reelCode':'videoId')+':'+post.video);
  if(!row||calendar.instant(row.at)!==calendar.instant(post.publishedAt))return;
  if(reel&&(row.postId===post.video||typeof row.reelCode!=='string'||!/^[\w-]{1,64}$/.test(row.reelCode)))return;
  return proof(row);
 }
 return {find,proof,byId};
}
function linkedCopies(DATA,root){
 if(root)try{
  const {rows}=JSON.parse(fs.readFileSync(path.join(DATA,'calendar.json'),'utf8'));
  if(Array.isArray(rows))return indexCopies(rows,root).find;
 }catch{}
 return ()=>undefined;
}
function register(app,{DATA,get,save,desktopRoot}){
 const file=path.join(DATA,'calendar.json');
 const snapshot=()=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{rows:[],checkedAt:null};
 const play=playback.player();
 function read(){
  const data=snapshot(),records=data.rows.filter(row=>row&&typeof row==='object');
  const copies=indexCopies(records,desktopRoot);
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
   if(!copies.byId(row.id))return {...visible,ambiguous:true,hasLocalCopy:false,edit:null};
   const previewProof=calendar.published(row)&&copies.proof(row)?.proof;
   return {...visible,hasLocalCopy:!!localReceipt(row,desktopRoot),...(previewProof?{previewProof}:{}),
    edit:calendar.canPropose(row)?get('calendar:'+row.id,'calendarEdit'):null};
  })};
 }
 app.get('/api/calendar/:id/preview',(req,res)=>
  play(req,res,()=>{
   const copies=indexCopies(snapshot().rows,desktopRoot);
   const row=copies.byId(req.params.id);
   if(!row)return;
   if(req.query?.proof!==undefined){
    const checked=copies.proof(row);
    if(!checked||checked.proof!==req.query.proof)return;
   }
   return localReceipt(row,desktopRoot);
  }));
 app.get('/api/calendar',(req,res)=>res.set('Cache-Control','no-store').json(read()));
 app.post('/api/calendar/edit',(req,res)=>{
  try{
   if(!req.is('application/json'))throw Error('JSON vereist.');
   const b=req.body,data=read(),row=data.rows.find(r=>r.id===b.id);
   if(!row||!calendar.canPropose(row)||data.checkedAt!==b.checkedAt||(row.edit?.version||0)!==b.version)return res.status(409).json({error:'Planning is gewijzigd. Lees opnieuw in.'});
   const changes=b.action==='reset'?null:validate(row,b);
   if(row.platform==='TikTok'&&changes?.action==='change'&&Date.parse(changes.at)!==Date.parse(row.at)){
    const occupied=require('./tiktok-cadence').fromRows(data.rows,row.id);
    const reason=T.conflict(Date.parse(changes.at),occupied);
    if(reason)throw Error(reason);
   }
   const item={id:'calendar:'+row.id,version:b.version+1,source:data.checkedAt,changes};
   save('calendarEdit',item);
   res.json(item);
  }catch(e){res.status(400).json({error:e.message})}
 });
}
module.exports={register,validate,linkedCopies};
