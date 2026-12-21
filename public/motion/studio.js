const el=id=>document.getElementById(id)
const audio=document.querySelector('audio'),canvas=document.querySelector('canvas')
const original=new URLSearchParams(location.search).has('original')
if(original){
 audio.src=audio.dataset.voice
 el('music').disabled=false
 el('music').textContent='Muziek uit'
 el('music').setAttribute('aria-pressed','false')
 el('edition').textContent='Maanlicht · Heart'
 el('version').textContent='Nieuwe tijdlijn openen'
 el('version').href=location.pathname
}else window.example=window.sarah
const labels=['Bank en bed','Lampen','Groep','Terugspoelen','Telefoon','Onderzoek','Takenlijst','Klok','Leeg podium']
Motion.modes.forEach((v,i)=>el('scene').add(new Option(labels[i],v)))
let rows=Motion.layout(window.example),index=0,stopAt=null,localAudio
const clock=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
function paint(){
 Motion.draw(canvas,rows,audio.currentTime)
 el('counter').textContent=clock(audio.currentTime)+' / '+clock(rows.at(-1).end)
}
function select(i,seek=true){
 index=i
 if(seek){
  stopAt=null;audio.pause()
  audio.currentTime=rows[i].start+Math.min(rows[i].duration*.78,rows[i].duration-.04)
 }
 const s=rows[i]
 el('number').textContent='Scène '+(i+1)
 el('caption').value=s.text
 el('focus').value=s.focus
 el('scene').value=s.scene
 el('accent').value=s.accent||'#ffcc82'
 Array.from(el('timeline').children).forEach((b,j)=>b.setAttribute('aria-current',j===i))
 paint()
}
function build(){
 el('timeline').replaceChildren()
 rows.forEach((s,i)=>{
  const btn=document.createElement('button'),stamp=document.createElement('span')
  stamp.textContent=clock(s.start)+'   /   '+String(i+1).padStart(2,'0')
  btn.append(stamp,document.createTextNode(s.text))
  btn.onclick=()=>select(i)
  el('timeline').append(btn)
 })
}
function update(){
 const s=rows[index]
 Object.assign(s,{text:el('caption').value,focus:el('focus').value.trim(),scene:el('scene').value,accent:el('accent').value})
 rows=Motion.layout(rows)
 el('timeline').children[index].lastChild.textContent=s.text
 paint()
}
for(const key of ['caption','focus','scene','accent'])el(key).oninput=update
el('preview').onclick=async()=>{
 audio.currentTime=rows[index].start
 stopAt=rows[index].end
 try{await audio.play()}catch{el('status').textContent='Audio kan niet worden gestart.'}
}
el('reset').onclick=()=>{
 rows[index]={...window.example[index]}
 rows=Motion.layout(rows);build();select(index)
}
el('save').onclick=()=>{
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob([JSON.stringify(rows,null,2)],{type:'application/json'}))
 link.download='motion-project.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
el('load').onchange=async e=>{
 const file=e.target.files[0];if(!file)return
 try{
  if(file.size>500000)throw Error()
  const data=JSON.parse(await file.text())
  if(data.length!==window.example.length)throw Error()
  const next=Motion.layout(data.map(({text,scene,focus,accent,duration},i)=>{
   if(typeof focus!=='string'||focus.length>28||text.length>96||duration!==window.example[i].duration||
      (accent!==undefined&&!/^#[a-f0-9]{6}$/i.test(accent)))throw Error()
   return {text,scene,focus,accent,duration}
  }))
  rows=next;build();select(0);el('status').textContent='Project geladen.'
 }catch{el('status').textContent='Kies een opgeslagen Night Shift-project met dezelfde tijdlijn.'}
}
const themeTrack=audio.dataset.theme,voiceTrack=audio.getAttribute('src')
el('music').onclick=async()=>{
 const on=original&&!localAudio&&el('music').getAttribute('aria-pressed')!=='true'
 const position=audio.currentTime,playing=!audio.paused
 stopAt=null
 audio.pause()
 if(localAudio){URL.revokeObjectURL(localAudio);localAudio=null;el('mix').value=''}
 audio.src=on?themeTrack:voiceTrack
 audio.currentTime=position
 el('music').setAttribute('aria-pressed',String(on))
 el('music').textContent=original?(on?'Muziek aan':'Muziek uit'):'Alleen stem'
 el('music').disabled=!original
 el('status').textContent=on?'De stem met de muziek van Maanlicht.':'Alleen de vertelstem.'
 if(playing)try{await audio.play()}catch{el('status').textContent='Druk op afspelen om verder te luisteren.'}
}
el('mix').onchange=e=>{
 const file=e.target.files[0];if(!file)return
 if(localAudio)URL.revokeObjectURL(localAudio)
 stopAt=null;audio.src=localAudio=URL.createObjectURL(file)
 el('music').setAttribute('aria-pressed','false')
 el('music').disabled=false
 el('music').textContent='Terug naar de stem'
}
audio.onloadedmetadata=()=>{
 if(Math.abs(audio.duration-rows.at(-1).end)>.3)el('status').textContent='Let op, je audio heeft een andere lengte dan de tijdlijn.'
 else if(localAudio)el('status').textContent='Lokale audio geladen.'
}
function sync(){
 if(stopAt!==null&&audio.currentTime>=stopAt){
  const at=stopAt;stopAt=null;audio.pause();audio.currentTime=at-.03
 }
 const next=Math.max(0,rows.findLastIndex(r=>r.start<=audio.currentTime))
 if(next!==index)select(next,false)
 paint()
}
audio.onseeked=sync
let raf
function tick(){sync();if(!audio.paused)raf=requestAnimationFrame(tick)}
audio.onplay=()=>{cancelAnimationFrame(raf);tick()}
audio.onpause=()=>{stopAt=null;cancelAnimationFrame(raf);paint()}
build();select(0,false)
