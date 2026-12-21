const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process')
const {chromium}=require('../test-output/ui-tools/node_modules/playwright-core')
const dir=path.resolve(process.argv[2])
const story=JSON.parse(fs.readFileSync(process.argv[3]||path.join(dir,'scenes.json')))
const engine=path.resolve(__dirname,'../public/motion/engine.js')
const timeline=require(engine).layout(story)
const fps=30,frames=Math.round(timeline.at(-1).end*fps)
async function render(){
 const b=await chromium.launch({channel:'msedge',headless:true})
 try{
  const p=await b.newPage()
  await p.setContent('<canvas width="1920" height="1080"></canvas>')
  await p.addScriptTag({path:engine})
  await p.evaluate(rows=>window.story=rows,timeline)
  const enc=spawn(path.resolve(__dirname,'../data/tools/ffmpeg.exe'),[
   '-loglevel','error','-y','-f','image2pipe','-framerate',String(fps),'-i','-',
   '-i',path.join(dir,'Mix.wav'),'-pix_fmt','yuv420p','-c:v','libx264','-preset','veryfast','-threads','4',
   '-crf','15','-c:a','aac','-b:a','192k','-movflags','+faststart',path.join(dir,process.argv[3]?'Night-Shift-edit.mp4':'Night-Shift.mp4')
  ],{windowsHide:true,stdio:['pipe','ignore','inherit']})
  const done=new Promise((yes,no)=>{enc.once('close',yes);enc.once('error',no)})
  try{
   for(let j=0;j<frames;j++){
    const data=await p.evaluate(time=>{
     const c=document.querySelector('canvas')
     Motion.draw(c,story,time)
     return c.toDataURL('image/jpeg',.952).split(',')[1]
    },j/fps)
    const buf=Buffer.from(data,'base64')
    if(!enc.stdin.write(buf))await require('node:events').once(enc.stdin,'drain')
    if(j%150===0)console.log(j,frames)
   }
  }finally{enc.stdin.end()}
  if(await done!==0)throw Error('FFmpeg render failed')
 }finally{await b.close()}
}
render().catch(e=>{console.error(e);process.exitCode=1})
