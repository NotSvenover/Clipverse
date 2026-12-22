const fs=require('node:fs/promises');
const path=require('node:path');

function label(value,fallback){
 const name=String(value||'').replace(/[<>:"/\\|?*\x00-\x1f]/g,' ').replace(/\s+/g,' ').trim().slice(0,72).replace(/[. ]+$/g,'');
 return !name||/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)?fallback:name;
}
function destination(root,clip,source,date){
 const stamp=date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
 const creator=label(source?.creator||source?.owner,'Overig');
 const title=label(clip.hook||clip.title,'Clip');
 const key=label(clip.id,'clip').slice(0,8);
 return path.join(root,'Montages',stamp,creator,title+' - '+key+' v'+Number(clip.revision)+'.mp4');
}
async function archive(root,dir,clip,source){
 const exp=clip.export;
 if(!root||clip.trashedAt||!exp||exp.revision!==clip.revision||!/^clip-[\w-]+\.mp4$/i.test(exp.file))return;
 const file=path.join(dir,exp.file);
 const stat=await fs.stat(file);
 const target=destination(root,clip,source,stat.mtime);
 await fs.mkdir(path.dirname(target),{recursive:true});
 try{await fs.copyFile(file,target,require('node:fs').constants.COPYFILE_EXCL)}
 catch(e){if(e.code!=='EEXIST')throw e}
 return target;
}
module.exports={archive,destination};
