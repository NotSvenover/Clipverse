'use strict';
const fs=require('node:fs'),path=require('node:path');
const calendar=require('../public/calendar-summary');
const time=require('../public/plan-time');
function fromRows(rows,except){
 const times=[];
 for(const r of calendar.distinct(rows)){
  if(r.platform!=='TikTok'||r.id===except&&except||!['completed','studio','vidiq','screenshot'].includes(r.status))continue;
  const at=Date.parse(r.at);
  if(Number.isFinite(at))times.push(at);
 }
 return times;
}
// Only the known local snapshot and active planner tasks are available here.
// The inbox transfer is a reservation, never a receipt of publication.
function reserved(DATA,jobs,ignore){
 let taken=[];
 if(DATA){
  const file=path.join(DATA,'calendar.json');
  if(fs.existsSync(file))taken=fromRows(JSON.parse(fs.readFileSync(file,'utf8')).rows);
 }
 for(const j of jobs){
  if(j.platform!=='tiktok'||j.retryable||j.id===ignore&&ignore||/^Geannuleerd|^Mislukt/.test(j.status))continue;
  const ms=j.at??Date.parse(j.created);
  if(Number.isFinite(ms))taken.push(ms);
 }
 return taken;
}
function guard(DATA,jobs,at,ignore){
 const reason=time.conflict(at??Date.now(),reserved(DATA,jobs,ignore));
 if(reason)throw Object.assign(Error(reason),{safe:reason});
}
module.exports={fromRows,reserved,guard};
