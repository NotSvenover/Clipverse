const test=require('node:test');
const assert=require('node:assert/strict');
const {bestLocal,warning,mayRefresh,betterAvailable}=require('../lib/source-quality');
const link={platform:'YouTube',kind:'video'};
const low={...link,importMethod:'vidiq',created:new Date(0).toISOString(),media:{width:640,height:360,fps:30}};
const full={...low,media:{width:1080,height:1920,fps:30}};
test('show true short side and prefer sharper local copies regardless of orientation',()=>{
 assert.equal(bestLocal([low,full]),full);
 assert.equal(bestLocal([full,low]),full);
 assert.match(warning(low),/360p/);
 assert.equal(warning(full),'');
 assert.equal(warning({}),'');
});
test('recheck on later explicit imports only and reject weaker or inaccessible formats',()=>{
 assert.equal(mayRefresh(link,low,1000),false);
 assert.equal(mayRefresh(link,low,900000),true);
 assert.equal(mayRefresh(link,full,900000),false);
 assert.equal(mayRefresh({...link,platform:'TikTok'},low,900000),false);
 assert.equal(mayRefresh(link,{...low,importMethod:undefined}),false);
 const fmt={...full.media,protocol:'https',vcodec:'avc'};
 assert.equal(betterAvailable({formats:[{...fmt,has_drm:true},{...fmt,protocol:'http'},low.media]},low),false);
 assert.equal(betterAvailable({formats:[fmt]},low),true);
 assert.equal(betterAvailable(null,low),false);
});
