'use strict';
// Shared source. build.mjs copies this file into both standalone bundles.
const { randomUUID, createHmac } = require('node:crypto');
const states = new Set(['running','completed','stopped','failed','question','approval','unknown','retrying']);
const controls = /[\x00-\x1f\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069]/gu;
const isKey = key => typeof key === 'string' && /^[a-f0-9]{64}$/.test(key);
const label = s => typeof s === 'string' ? Array.from(s.replace(controls,' ').trim()).slice(0,96).join('') : '';
function normalize(row) {
  const {sessionId,turnId,state}=row;
  if (![sessionId,turnId].every(s=>typeof s==='string' && s.length<=256 && s.trim() && s.replace(controls,'')===s)
      || !states.has(state)) throw new TypeError('Invalid task identity or state');
  const project = label(typeof row.project==='string' ? row.project.split(/[\\/]/).filter(Boolean).at(-1) : '');
  return {sessionId,turnId,state,project,title:label(row.title)};
}
function sign(key,body) {
  return createHmac('sha256',Buffer.from(key,'hex')).update(body).digest('hex');
}
async function post({url,headers,body}) {
  const r=await fetch(url,{method:'POST',headers,body,redirect:'error',signal:AbortSignal.timeout(2500)});
  await r.body?.cancel();
  return r.status;
}
function connect(app,send=post,options={}) {
  const port=Number(options.port ?? 48736);
  const key=options.key;
  if(!['pi','dsh'].includes(app)||!isKey(key)||!Number.isInteger(port)||port<1||port>65535)
    throw new Error('请为采集器配置各自的 64 位十六进制临时密钥和有效本机端口');
  const runtime=randomUUID();
  const url=`http://127.0.0.1:${port}/v1/snapshot`;
  const tasks=new Map();
  let seq=0,closed=false,debounce,tail=Promise.resolve(true),pending=false;
  function dispatch(offline=false) {
    const body=JSON.stringify({app,runtime,seq:++seq,at:Date.now(),offline,rows:offline?[]:[...tasks.values()]});
    const headers={'content-type':'application/json','x-pet-source':app,'x-pet-signature':sign(key,body)};
    return Promise.resolve().then(()=>send({url,headers,body})).then(code=>code===204,()=>false);
  }
  // Serialize the wire, coalescing updates while a previous snapshot is in flight.
  function flush() {
    clearTimeout(debounce);debounce=undefined;
    if(closed||pending)return tail;
    pending=true;
    tail=tail.then(()=>{pending=false; return closed?false:dispatch()});
    return tail;
  }
  const timer=setInterval(flush,options.heartbeatMs??3500);
  timer.unref?.();
  return {
    set(input) {
      if(closed)return;
      const row=normalize(input);
      const previous=tasks.get(row.sessionId);
      if(previous && Object.keys(row).every(k=>previous[k]===row[k]))return;
      if(!previous && tasks.size>=256) {
        const old=[...tasks.values()].find(r=>['completed','stopped','failed','unknown'].includes(r.state));
        if(!old)throw new RangeError('Too many live sessions');
        tasks.delete(old.sessionId);
      }
      tasks.set(row.sessionId,row);
      debounce ??= setTimeout(flush,40);
    },
    remove(sessionId) {
      if(closed||!tasks.delete(sessionId))return;
      debounce ??= setTimeout(flush,40);
    },
    flush,
    close() {
      if(!closed){ closed=true;clearInterval(timer);clearTimeout(debounce);tail=tail.then(()=>dispatch(true)); }
      return tail;
    }
  };
}
module.exports={connect,normalize,isKey,sign};
