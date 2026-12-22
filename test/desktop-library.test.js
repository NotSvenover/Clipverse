const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {archive,destination}=require('../lib/desktop-library');
test('archive only current exports, keep existing files and use safe paths',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'cv-archive-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const clip={id:'ab12',title:'What: now?',revision:1,export:{revision:1,file:'clip-ab12-1.mp4'}};
 const source={creator:'CON'};
 assert.equal(destination(root,clip,source,new Date(2026,11,22)),path.join(root,'Montages','2026-12-22','Overig','What now - ab12 v1.mp4'));
 const file=path.join(root,clip.export.file);
 await fs.writeFile(file,'first');
 const target=await archive(root,root,clip,source);
 await fs.writeFile(target,'keep');
 await archive(root,root,clip,source);
 assert.equal(await fs.readFile(target,'utf8'),'keep');
 for(const item of [{trashedAt:1},{revision:2},{export:{file:'../clip-x.mp4',revision:1}}]){
  assert.equal(await archive(root,root,{...clip,...item},source),undefined);
 }
});
