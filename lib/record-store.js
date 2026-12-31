'use strict';
// A source query must not load other streams' captions into JS. Keep the
// existing row order and parse fresh copies so edits only persist on save.
function records(db){
 const scoped="kind IN ('clip','transcript')",source="json_extract(body,'$.sourceId')";
 db.exec('CREATE INDEX IF NOT EXISTS records_source ON records(kind,'+source+') WHERE '+scoped);
 const list=db.prepare('SELECT body FROM records WHERE kind=?');
 const own=db.prepare('SELECT body FROM records WHERE '+scoped+' AND kind=? AND '+source+'=? ORDER BY rowid');
 const one=db.prepare('SELECT body FROM records WHERE id=? AND kind=?');
 const write=db.prepare('INSERT OR REPLACE INTO records VALUES(?,?,?)');
 function all(kind,sourceId){
  if(arguments.length===1)return list.all(kind).map(parse);
  if(!['clip','transcript'].includes(kind))throw Error('Onbekend soort bronitem.');
  return typeof sourceId==='string'&&sourceId?own.all(kind,sourceId).map(parse):[];
 }
 function get(id,kind){
  const r=typeof id==='string'&&id&&one.get(id,kind);
  return r?parse(r):null;
 }
 return {all,get,save:(kind,o)=>write.run(o.id,kind,JSON.stringify(o))};
}
const parse=row=>JSON.parse(row.body);
module.exports={records};
