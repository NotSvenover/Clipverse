const test=require('node:test');
const assert=require('node:assert/strict');
const {bestLocal,warning,mayRefresh,target,issue,compare,fullHD}=require('../lib/source-quality');
const link={platform:'YouTube',kind:'video'};
const low={...link,importMethod:'vidiq',created:new Date(0).toISOString(),media:{width:640,height:360,fps:30}};
const full={...low,media:{width:1080,height:1920,fps:30}};
test('show true short side and prefer sharper local copies regardless of orientation',()=>{
 assert.equal(bestLocal([low,full]),full);
 assert.equal(bestLocal([full,low]),full);
 assert.equal(bestLocal([{media:{width:1440,height:1080,fps:60}},full]),full);
 assert.match(warning(low),/360p/);
 assert.equal(warning(full),'');
 assert.equal(warning({}),'');
});
test('all explicit video imports can upgrade without a 1080p ceiling',()=>{
 assert.equal(mayRefresh(link),true);
 assert.equal(mayRefresh({platform:'Twitch',kind:'vod'}),true);
 assert.equal(mayRefresh({platform:'Kick',kind:'clip'}),true);
 assert.equal(mayRefresh({...link,platform:'TikTok'}),false);
 assert.equal(mayRefresh({...link,kind:'channel'}),false);
 const fmt={...full.media,protocol:'https',vcodec:'avc'};
 const hd={...fmt,width:3840,height:2160,acodec:'none',fps:60};
 const formats=[{...hd,has_drm:true},{...hd,protocol:'http'},hd,fmt,low.media];
 assert.equal(target({formats},'YouTube'),fmt);
 formats.push({protocol:'https',vcodec:'none',acodec:'opus'});
 assert.equal(target({formats},'YouTube'),hd);
 assert.equal(target(null,'YouTube'),null);
 assert.equal(compare(hd,{...hd,fps:59.94}),0);
 assert.ok(compare(hd,{...hd,fps:30})>0);
 assert.equal(bestLocal([full,{media:hd}]).media,hd);
 assert.match(issue('YouTube',full.media,hd),/1080p.*2160p/);
 assert.match(issue('YouTube',low.media,null),/360p/);
 assert.match(issue('YouTube',low.media,low.media),/Full HD/);
 assert.equal(issue('YouTube',hd,fmt),'');
});
test('a provider maximum below Full HD remains a preview, even with a 1080p output',()=>{
 for(const [width,height] of [[640,360],[720,1280],[1080,1440],[854,480],[1280,720],[1920,800],[0,0]]){
  const media={width,height,fps:60};
  assert.equal(fullHD(media),false);
  for(const name of ['Twitch','Kick','YouTube'])assert.match(issue(name,media,media),/Full HD/);
  if(width)assert.match(warning({platform:'Twitch',media}),/proefmontage/);
 }
 for(const [width,height] of [[1920,1080],[1080,1920],[2560,1440],[2160,3840]]){
  assert.ok(fullHD({width,height}));
  assert.equal(issue('YouTube',{width,height}), '');
 }
 assert.equal(fullHD({width:1920,height:Infinity}),false);
 assert.equal(fullHD(null),false);
});
test('Twitch picks the highest playable VOD rendition, economy only on request',()=>{
 const {select}=require('../lib/archive-media');
 const hls={protocol:'m3u8_native',url:'https://cdn.test/index.m3u8'};
 const formats=['480p','1080p60','1440p60','1080p'].map(format_id=>({...hls,format_id}));
 formats.push({...hls,height:2160,has_drm:true},{...hls,height:2160,acodec:'none'},
  {...hls,height:2160,url:'http://cdn.test/file'},{...hls,height:2160,protocol:'mhtml',vcodec:'none'});
 assert.equal(select({formats}).format_id,'1440p60');
 assert.equal(select({formats},'scan').format_id,'480p');
 formats.push({...hls,format_id:'Source',height:2160,fps:60});
 assert.equal(select({formats},'edit').format_id,'Source');
 assert.match(require('node:fs').readFileSync(require.resolve('../public/index.html'),'utf8'),/id="archiveQuality"><option value="edit" selected/);
});
test('queue explicitly separates quality recheck from accepting the lower copy',()=>{
 const now=Date.now(),job={id:'a',type:'url',sourceId:'src',status:'failed',errorCode:'SOURCE_QUALITY',qualityLabel:'360p · 30 fps',events:[]};
 const ctx={time:String,when:String,esc:String,clips:new Map(),sources:new Map(),exported:()=>false};
 const ui=require('../public/queue');
 const card=ui.card(job,ctx,now);
 assert.match(card,/data-retry="a">Opnieuw naar Full HD zoeken/);
 assert.match(card,/data-use-available="yes">Alleen proefmontage · 360p/);
 assert.match(ui.card({...job,qualityLabel:'1080p · 60 fps'},ctx,now),/Doorgaan met 1080p/);
 assert.doesNotMatch(ui.card({...job,errorCode:'other'},ctx,now),/data-use-available/);
});
