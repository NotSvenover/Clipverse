'use strict';
// Use the installed selector without a network request or account.
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {formatArgs}=require('../lib/ingest');
const dir=path.resolve(__dirname,'../data/tools');
const wheels=JSON.parse(fs.readFileSync(path.join(dir,'yt-dlp-wheels.json'),'utf8'));
const env={...process.env,PYTHONPATH:wheels.map(file=>path.join(dir,file)).join(path.delimiter)};
function run(platform,formats,expected){
 const info={id:'test',title:'test',extractor:'generic',webpage_url:'https://example.invalid/video',
  formats:formats.map(f=>({ext:'mp4',vcodec:'avc1',acodec:'aac',url:'https://example.invalid/'+f.format_id+'.mp4',...f}))};
 const output=execFileSync('py.exe',['-3','-B','-m','yt_dlp','--ignore-config','--no-plugin-dirs','--no-cache-dir',
  '--simulate','--load-info-json','-',...formatArgs({platform}),'--print','%(format_id)s'],
  {input:JSON.stringify(info),env,windowsHide:true,encoding:'utf8',timeout:15000});
 assert.equal(output.trim(),expected);
 console.log(platform,output.trim());
}
const hd={format_id:'hd',preference:10,width:1920,height:1080,fps:60};
const high={format_id:'high',width:3840,height:2160,fps:30};
const top={...high,format_id:'top',fps:60,acodec:'none'};
const audio={format_id:'aac',vcodec:'none',abr:160};
run('YouTube',[hd,high,top,audio],'top+aac');
run('YouTube',[hd,high,top],'high');
run('YouTube',[hd,high,{...top,url:'http://example.invalid/top.mp4'},audio],'high');
run('Twitch',[hd,high],'high');
run('Kick',[hd,high],'high');
run('TikTok',[high,{...hd,format_id:'download'}],'download');
