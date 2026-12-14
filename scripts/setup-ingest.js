const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const dir = path.join(__dirname, '..', 'data', 'tools');
const packages = {'yt-dlp':'2026.12.6','yt-dlp-ejs':'0.9.0'};

async function get(url) {
  const response = await fetch(url, {signal:AbortSignal.timeout(120000)});
  if (!response.ok) throw Error(`Setup yt-dlp: HTTP ${response.status} voor ${new URL(url).hostname}`);
  return response;
}
async function install() {
  const manifest = path.join(dir,'yt-dlp-wheels.json');
  if (await fs.stat(manifest).catch(()=>null)) return;
  await fs.mkdir(dir,{recursive:true});
  const wheels=[];
  for(const [name,version] of Object.entries(packages)){
    const metadata=await (await get(`https://pypi.org/pypi/${name}/${version}/json`)).json();
    const wheel=metadata.urls.find(file=>file.filename.endsWith('-py3-none-any.whl'));
    if(!wheel||!/^https:\/\/files\.pythonhosted\.org\//.test(wheel.url))throw Error('Geen portable wheel voor '+name);
    const binary=Buffer.from(await (await get(wheel.url)).arrayBuffer());
    if(crypto.createHash('sha256').update(binary).digest('hex')!==wheel.digests.sha256)throw Error('Checksum wijkt af voor '+name);
    await fs.writeFile(path.join(dir,wheel.filename),binary);
    wheels.push(wheel.filename);
  }
  await fs.writeFile(manifest,JSON.stringify(wheels));
  console.log('yt-dlp en YouTube JavaScript-componenten lokaal geïnstalleerd.');
}
install().catch(error=>{console.error(error.message,error.cause?.code||'');process.exitCode=1;});


