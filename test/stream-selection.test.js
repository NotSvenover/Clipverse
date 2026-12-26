'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');
const media=require('../lib/media');
const {checkRender}=require('../lib/short-video');
const {withMontage}=require('../lib/editor');

// Two single-frequency test signals distinguish the tracks after AAC encoding.
// Ignore codec priming and the edges of each one-second clip.
function amplitude(pcm,hz){
 let re=0,im=0;
 const first=1600,last=14400;
 assert.ok(pcm.length>=last*2);
 for(let i=first;i<last;i++){
  const phase=2*Math.PI*hz*i/16000,x=pcm.readInt16LE(2*i);
  re+=x*Math.cos(phase);im+=x*Math.sin(phase);
 }
 return Math.hypot(re,im)/(last-first);
}

test('one explicit source selection for analysis, editing and export',async t=>{
 const previous=process.env.CLIPVERSE_TEST_RUN;
 process.env.CLIPVERSE_TEST_RUN='streams-'+randomUUID();
 t.after(()=>{
  if(previous===undefined)delete process.env.CLIPVERSE_TEST_RUN;
  else process.env.CLIPVERSE_TEST_RUN=previous;
 });
 t.after(media.configure({mode:()=>'eco',threads:()=>1}));
 const dir=media.scratchDirectory(),file=name=>path.join(dir,name);
 await fs.mkdir(dir,{recursive:true});
 const generate=args=>media.run(['-y',...args],undefined,undefined,dir,undefined,true);
 const read=args=>media.run(args,undefined,undefined,dir);
 const source=file('combined.mp4');
 await fs.writeFile(file('words.srt'),'1\n00:00:00,000 --> 00:00:00,950\nUnused subtitle\n');
 await generate(['-f','lavfi','-i','color=red:s=192x192','-frames:v','1','-c:v','png','cover.png']);
 // The second video has more pixels and the second audio more channels.
 // Both have the default flag to expose any accidental automatic selection.
 await generate(['-i','cover.png','-f','lavfi','-i','testsrc2=s=160x90:r=12:d=1',
  '-f','lavfi','-i','sine=frequency=317:sample_rate=16000:duration=1',
  '-f','lavfi','-i','sine=frequency=877:sample_rate=16000:duration=1','-i','words.srt',
  '-f','lavfi','-i','color=blue:s=320x128:r=10:d=1',
  '-map','2:a','-map','1:v','-map','3:a','-map','4:s','-map','5:v','-map','0:v',
  '-filter:v:0','setsar=4/3','-c:v','libx264','-preset','ultrafast','-c:v:2','png',
  '-c:a','aac','-ac:a:1','2','-c:s','mov_text','-disposition:v:2','attached_pic',
  '-disposition:v:0','0','-disposition:v:1','default','-disposition:a:0','0','-disposition:a:1','default',source]);
 const info=await media.verifyDownload(source);
 async function signals(input,map=[]){
  const {data}=await read(['-i',input,...map,'-vn','-ar','16000','-ac','1','-f','s16le','pipe:1']);
  return [317,877].map(hz=>amplitude(data,hz));
 }
 async function firstTrack(input){
  const [first,second]=await signals(input);
  assert.ok(first>200&&second<first*.05,'expected the first track, measured '+[first,second]);
 }
 async function moving(input){
  const {data}=await read(['-i',input,'-vf','fps=4,scale=32:18','-an','-pix_fmt','gray','-f','rawvideo','pipe:1']);
  const size=32*18;
  assert.equal(data.length,4*size);
  assert.ok(data.subarray(0,size).some((v,i)=>Math.abs(v-data[3*size+i])>20),'expected motion instead of the static alternate or cover');
 }
 const clip={id:'preview',revision:1,inputMedia:info,start:0,end:1,layout:'fit',outputSize:720,
  outputRatio:'original',captions:[],hideCaptions:true,hookEnabled:false,normalizeAudio:false,preset:'clean'};
 const render=async(input,options)=>{
  const {output}=await media.render(input,options,dir);
  const quality=await checkRender(file(output),options,options.inputMedia);
  return {output:file(output),result:quality.info};
 };
 await t.test('stream identities, geometry, SAR and real analysis samples use the selected tracks',async()=>{
  assert.deepEqual(info.streams,{version:2,video:1,audio:0,videoCount:2,audioCount:2,subtitleCount:1,attachedPictures:1});
  assert.deepEqual([info.width,info.height,info.fps,info.sar,info.needsProxy],[160,90,12,4/3,true]);
  await moving(source);await firstTrack(source);
  const [first,second]=await signals(source,['-map','0:a:1']);
  assert.ok(second>200&&first<second*.05,'explicit caller selection must remain intact');
 });
 await t.test('only the selected stream supplies rotation and the rotated sample aspect',async()=>{
  for(const index of [0,1]){
   const target=file('rotation-'+index+'.mp4');
   await generate(['-display_rotation:v:'+index,'90','-i',source,'-map','0:V:0','-map','0:a:0','-map','0:V:1','-c','copy',target]);
   const current=await media.probe(target);
   assert.deepEqual([current.width,current.height,current.sar],index===0?[90,160,3/4]:[160,90,4/3]);
  }
 });
 await t.test('Matroska and AVI stream headers retain selected geometry and sound',async()=>{
  for(const ext of ['mkv','avi']){
   const target=file('motion.'+ext);
   await generate(['-i',source,'-map','0:V:0','-map','0:a:0','-c','copy',target]);
   const current=await media.verifyDownload(target);
   assert.deepEqual([current.width,current.height,current.sar,current.audio],[160,90,4/3,true]);
  }
 });
 await t.test('delayed starts preserve elapsed duration and identical packets on a zero-based browser timeline',async()=>{
  const hashes=async input=>(await read(['-i',input,'-map','0:V:0','-map','0:a:0?','-c','copy','-f','streamhash','-'])).data;
  const frame=async input=>(await read(['-ss','0.45','-i',input,'-frames:v','1','-vf','scale=32:18','-pix_fmt','gray','-f','rawvideo','-'])).data;
  // MP4 can report the original duration even for a very late start. The
  // Matroska header in this fixture counts the initial offset as duration.
  for(const [name,delay,audio] of [['short.mp4',.125,true],['long.mp4',4142.033,true],
    ['long.mkv',4142.033,true],['silent-late.mp4',.125,false]]){
   const input=file(name),target=file('browser-'+name+'.mp4');
   await generate(['-i',source,'-map','0:V:0',...(audio?['-map','0:a:0']:[]),
    '-c','copy','-output_ts_offset',String(delay),input]);
   const delayed=await media.verifyDownload(input);
   assert.ok(delayed.startTime>0&&Math.abs(delayed.startTime-delay)<.07);
   assert.ok(Math.abs(delayed.duration-1)<.1,'duration should be elapsed media time');
   assert.equal(delayed.needsProxy,true);
   assert.equal(await media.browserCopy(input,target,delayed),'remux');
   const normalized=await media.probe(target);
   assert.deepEqual([normalized.startTime,normalized.audio,normalized.sar,normalized.needsProxy],[0,audio,4/3,false]);
   assert.ok(Math.abs(normalized.duration-delayed.duration)<.01);
   assert.deepEqual(await hashes(input),await hashes(target));
   const sought=await frame(input);
   assert.equal(sought.length,32*18);
   assert.deepEqual(sought,await frame(target));
  }
 });
 await t.test('browser fallback can re-encode a delayed source while preserving its first track and SAR',async()=>{
  const input=file('retry.mp4'),target=file('compat.mp4');
  await generate(['-i',source,'-map','0:V:0','-map','0:a:0','-c','copy','-output_ts_offset','0.125',input]);
  const before=await media.probe(input);
  assert.equal(await media.browserCopy(input,target,before,undefined,true),'transcode');
  const after=await media.probe(target);
  assert.deepEqual([after.startTime,after.sar,after.needsProxy],[0,4/3,false]);
  assert.ok(Math.abs(after.duration-before.duration)<.1);
  await firstTrack(target);
 });
 await t.test('ordinary and layered renders omit artwork, extra video, alternate sound and embedded captions',async()=>{
  const caption={...clip,id:'split',layout:'split',outputRatio:'9:16',hideCaptions:false,
   captions:[{start:.05,end:.94,text:'One caption.'}]};
  for(const options of [clip,caption]){
   const {output,result}=await render(source,options);
   assert.deepEqual(result.streams,{version:2,video:0,audio:1,videoCount:1,audioCount:1,subtitleCount:0,attachedPictures:0});
   assert.equal(result.needsProxy,false);
   assert.equal(result.sar,options.layout==='fit'?4/3:1);
   const ass=await fs.readFile(file('captions-'+options.id+'-1.ass'),'utf8');
   assert.equal((ass.match(/^Dialogue:/gm)||[]).length,options.hideCaptions?0:1);
   assert.doesNotMatch(ass,/Unused subtitle/);
   await moving(output);await firstTrack(output);
  }
 });
 await t.test('non-contiguous editing preserves the selected video and audio across a cut',async()=>{
  const edit={...clip,segments:[{start:0,end:.5},{start:.6,end:1}],peak:.4};
  await withMontage(edit,{file:source,media:info},dir,undefined,async(_,result)=>{
   assert.deepEqual([result.media.width,result.media.height,result.media.sar],[160,90,4/3]);
   assert.equal(result.media.streams.audioCount,1);
   const {data}=await read(['-i',result.file,'-vn','-ar','16000','-ac','1','-f','s16le','pipe:1']);
   assert.ok(amplitude(data,317)>amplitude(data,877)*8);
  });
 });
 await t.test('an audio-only file stays invalid with or without artwork',async()=>{
  for(const cover of [false,true]){
   const target=file(cover?'album.mp4':'sound.mp4');
   await generate(['-i',source,'-map','0:a:0',...(cover?['-map','0:v:2','-disposition:v:0','attached_pic']:[]),'-c','copy',target]);
   await assert.rejects(media.probe(target),/geen leesbare video/);
   await assert.rejects(media.verifyDownload(target),/Geen afspeelbare video/);
  }
 });
 await t.test('video-only input stays silent and burned text does not create an extra subtitle track',async()=>{
  const target=file('silent.mp4');
  await generate(['-i',source,'-map','0:V:0','-vf','subtitles=words.srt','-an','-c:v','libx264','-preset','ultrafast',target]);
  const inputMedia=await media.verifyDownload(target);
  assert.equal(inputMedia.audio,false);
  assert.equal(inputMedia.streams.audio,null);
  const {output,result}=await render(target,{...clip,id:'silent',inputMedia});
  assert.equal(result.audio,false);
  assert.equal(result.streams.subtitleCount,0);
  await moving(output);
 });
 await t.test('already mixed audio stays a single track containing both signals',async()=>{
  const target=file('mixed.mp4');
  await generate(['-i',source,'-filter_complex','[0:a:0][0:a:1]amix=inputs=2[mix]','-map','0:V:0',
   '-map','[mix]','-c:v','copy','-c:a','aac',target]);
  const inputMedia=await media.verifyDownload(target);
  const {output,result}=await render(target,{...clip,id:'mix',inputMedia});
  assert.equal(result.streams.audioCount,1);
  assert.ok((await signals(output)).every(value=>value>100));
 });
});
