'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {plainSdVideo}=require('../lib/media');

const stream=(size,pixels='yuv420p(progressive)',codec='h264')=>
 '  Stream #0:0[0x1](und): Video: '+codec+' (High) (avc1 / 0x31637661), '+pixels+', '+size+' [SAR 1:1 DAR 16:9], 30 fps';
test('Only untagged SD H.264 video receives the SD matrix hint',()=>{
 for(const size of ['320x180','720x480','720x576','960x540','360x640','1276x718']){
  assert.equal(plainSdVideo(stream(size)),true,size);
  assert.equal(plainSdVideo(stream(size,'yuv420p')),true,size);
 }
 for(const size of ['1280x720','1920x1080','540x960','720x1280']){
  assert.equal(plainSdVideo(stream(size)),false,size);
 }
 for(const codec of ['vp9','av1','hevc','mpeg2video']){
  assert.equal(plainSdVideo(stream('960x540','yuv420p',codec)),false,codec);
 }
});
test('Color hints skip declared range, transfer, primaries, matrix and HDR metadata',()=>{
 for(const pixels of ['yuv420p(tv, bt709, progressive)','yuv420p(tv, smpte170m, progressive)',
  'yuv420p(tv, unknown/unknown/bt709, progressive)','yuv420p(pc)','yuv420p(tv)',
  'yuv420p10le','yuvj420p','yuv420p(tv, bt2020nc/bt2020/smpte2084, progressive)']){
  assert.equal(plainSdVideo(stream('960x540',pixels)),false,pixels);
 }
 for(const extra of ['DOVI configuration record','HDR10+','Content light level metadata','Mastering display metadata','arib-std-b67']){
  assert.equal(plainSdVideo(stream('960x540')+'\n    Side data:\n      '+extra),false,extra);
 }
});
test('Rotation and ambiguous inputs are not inferred from the decoded output stream',()=>{
 const first=stream('960x540'),second=stream('320x180').replace('#0:0','#0:1');
 assert.equal(plainSdVideo(first+'\n    displaymatrix: rotation of -90.00 degrees'),false);
 assert.equal(plainSdVideo(first+'\n'+second),false);
 assert.equal(plainSdVideo('Output #0, null\n'+first),false);
 assert.equal(plainSdVideo(first+'\r\n  Stream #0:1: Audio: aac\r\nOutput #0, null\r\n'+second),true);
 assert.equal(plainSdVideo(''),false);
});
