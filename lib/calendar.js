const fs=require('node:fs');
const path=require('node:path');
const T=require('../public/plan-time');
const files=require('./desktop-library');
function validate(row,body,now=Date.now()){
 const {local,title,text,tags,privacy,comments,category,action}=body;
 if(!['change','cancel'].includes(action))throw Error('Kies een actie.');
 if(action==='cancel')return {action};
 const at=T.resolve(local,body.offset,now);
 const yt=row.platform==='YouTube';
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
 const file=row?.localCopy,rel=file?.relative;
 if(!row?.id||!root||typeof rel!=='string'||!/^[a-f0-9]{64}$/.test(file.sha256)||
  !Number.isSafeInteger(file.size)||file.size<=0||!rel.endsWith('.mp4')||
  rel.split('/').some(s=>!s||s.startsWith('.')||/[\\:]/.test(s)))return;
 const full=path.resolve(root,rel);
 if(!files.localPath(full)||path.relative(root,full).split(path.sep).join('/')!==rel)return;
 return {full,rel,size:file.size,sha256:file.sha256};
}
function register(app,{DATA,get,save,desktopRoot}){
 const file=path.join(DATA,'calendar.json');
 const snapshot=()=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{rows:[],checkedAt:null};
 const cache=new Map();
 function read(){
  const data=snapshot();
  const trial={},tiktokTrial={};
  for(const row of data.rows){
   if(!Number.isFinite(Date.parse(row.at)))continue;
   const day=T.local(Date.parse(row.at)).slice(0,10);
   tiktokTrial[day]??=require('./shorts-trial').trial(data.rows,day,'TikTok');
   trial[day]??=require('./shorts-trial').trial(data.rows,day);
  }
  return {...data,trial,tiktokTrial,rows:data.rows.map(row=>{
   const {localCopy,...visible}=row;
   return {...visible,hasLocalCopy:!!localReceipt(row,desktopRoot),edit:get('calendar:'+row.id,'calendarEdit')};
  })};
 }
 app.get('/api/calendar/:id/preview',async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  const gone=()=>res.status(404).json({error:'De gecontroleerde kopie is niet meer beschikbaar.'});
  try{
   const row=snapshot().rows.find(r=>r.id===req.params.id);
   const item=localReceipt(row,desktopRoot);
   if(!item)return gone();
   const stat=await fs.promises.lstat(item.full,{bigint:true});
   if(!stat.isFile()||stat.size!==BigInt(item.size)||path.relative(item.full,await fs.promises.realpath(item.full)))return gone();
   const key=[item.full,item.sha256,stat.dev,stat.ino,stat.ctimeNs,stat.mtimeNs].join('|');
   if(cache.get(row.id)!==key){
    const checked=await files.inspect(item.full,item);
    if(!checked.mp4)return gone();
    if(cache.size>=64)cache.clear();
    cache.set(row.id,key);
   }
   if(req.destroyed||res.headersSent)return;
   res.type('video/mp4').sendFile(item.rel,{root:desktopRoot,dotfiles:'deny',cacheControl:false},err=>{
    if(!err||res.headersSent||req.destroyed)return;
    if(err.status===416)return res.status(416).set('Content-Range','bytes */'+item.size).end();
    gone();
   });
  }catch{gone()}
 });
 app.get('/api/calendar',(req,res)=>res.set('Cache-Control','no-store').json(read()));
 app.post('/api/calendar/edit',(req,res)=>{
  try{
   if(!req.is('application/json'))throw Error('JSON vereist.');
   const b=req.body,data=read(),row=data.rows.find(r=>r.id===b.id);
   if(!row||data.checkedAt!==b.checkedAt||(row.edit?.version||0)!==b.version)return res.status(409).json({error:'Planning is gewijzigd. Lees opnieuw in.'});
   const changes=b.action==='reset'?null:validate(row,b);
   const item={id:'calendar:'+row.id,version:b.version+1,source:data.checkedAt,changes};
   save('calendarEdit',item);
   res.json(item);
  }catch(e){res.status(400).json({error:e.message})}
 });
}
module.exports={register,validate};
