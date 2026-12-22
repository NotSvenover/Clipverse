const fs = require('node:fs');
const path = require('node:path');
const { vault } = require('./accounts');
const host = 'http://127.0.0.1:4007/api/public/v1/';

async function request(endpoint, key, data) {
  const res = await fetch(host + endpoint, {
    method: data ? 'POST' : 'GET',
    headers: { Authorization: key },
    redirect: 'error',
    signal: AbortSignal.timeout(data ? 120000 : 5000),
    body: data,
  });
  if (!res.ok) throw Error('Postiz HTTP ' + res.status);
  return res.json();
}

async function status() {
  const { key } = await vault('postiz');
  if (!key) return {connected:false};
  const channels = await request('integrations',key);
  if (!Array.isArray(channels)) throw Error('Ongeldige reactie');
  return {connected:true, channels:channels.length};
}

async function upload(file) {
  const { key } = await vault('postiz');
  if (!key) throw Error('Koppeling ontbreekt');
  const data = new FormData();
  data.append('file', await fs.openAsBlob(file,{type:'video/mp4'}), path.basename(file));
  const result = await request('upload',key,data);
  if (!result?.id || !result.path) throw Error('Geen mediabevestiging');
  return {id:result.id};
}
module.exports={status,upload};
