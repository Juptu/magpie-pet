import {createServer} from 'node:http';
import {timingSafeEqual} from 'node:crypto';
import {once} from 'node:events';
import bridge from './bridge.cjs';

const apps = {pi:'PI-Desktop', dsh:'DeepSeek Harness'};
const labels={question:'🟠 等待回答',approval:'🟡 等待授权',failed:'🔴 运行失败',completed:'🟢 已完成',
  running:'🔵 运行中',retrying:'🔵 重试中',stopped:'⚪ 已停止',unknown:'⚫ 状态未知'};
const priority=Object.keys(labels);
const lease=12000;
export function render(rows) {
  return rows.map(r=>[apps[r.app],r.project||'未指定项目',r.title||'会话',`#${r.sessionId.slice(-8)}`,labels[r.state]].join('  ·  ')).join('\n') || '等待任务启动…';
}
function validSnapshot(s,app) {
  if(!s || s.app!==app || typeof s.runtime!=='string' || !/^[a-f0-9-]{36}$/.test(s.runtime)
    || !Number.isSafeInteger(s.seq)||s.seq<1||!Number.isSafeInteger(s.at)||typeof s.offline!=='boolean'
    || !Array.isArray(s.rows)||s.rows.length>256||Object.keys(s).length!==6)return false;
  const ids=new Set();
  for(const r of s.rows){
    const clean=bridge.normalize(r);
    if(ids.has(r.sessionId)||Object.keys(r).length!==5||Object.keys(clean).some(k=>r[k]!==clean[k]))return false;
    ids.add(r.sessionId);
  }
  return true;
}
export async function listen({keys,port=48736,now=Date.now}) {
  if(!bridge.isKey(keys?.pi)||!bridge.isKey(keys?.dsh)||keys.pi===keys.dsh)throw Error('需要两个不同的本地采集密钥');
  const sources=new Map();
  const offline=s=>s.offline||now()-s.seen>=lease;
  function ingest(s){
    const previous=sources.get(s.app);
    const retired=previous?.retired??new Set();
    if(retired.has(s.runtime)||Math.abs(now()-s.at)>30000)return 409;
    if(previous?.runtime===s.runtime){
      if(s.seq<=previous.seq||previous.offline)return 409;
    }else{
      if(s.offline||previous&&!offline(previous))return 409;
      if(previous)retired.add(previous.runtime);
    }
    sources.set(s.app,{runtime:s.runtime,retired,seq:s.seq,offline:s.offline,seen:now(),rows:s.offline?previous.rows:s.rows});
    return 204;
  }
  const server=createServer({headersTimeout:4000,requestTimeout:5000,maxHeaderSize:4096},async(req,res)=>{
    const end=status=>{res.writeHead(status,{'cache-control':'no-store','connection':'close'});res.end()};
    try{
      if(req.method!=='POST'||req.url!=='/v1/snapshot')return end(404);
      const app=req.headers['x-pet-source'],sig=req.headers['x-pet-signature'];
      if(req.headers.origin||!Object.hasOwn(apps,app)||!sig||!/^[a-f0-9]{64}$/.test(sig))return end(401);
      if(req.headers['content-type']!=='application/json')return end(415);
      const chunks=[];let bytes=0;
      for await(const chunk of req){bytes+=chunk.length;if(bytes>1024*1024)return end(413);chunks.push(chunk)}
      const body=Buffer.concat(chunks);
      const expected=Buffer.from(bridge.sign(keys[app],body),'hex');
      if(!timingSafeEqual(expected,Buffer.from(sig,'hex')))return end(401);
      const snapshot=JSON.parse(body.toString('utf8'));
      return end(validSnapshot(snapshot,app)?ingest(snapshot):400);
    }catch{if(!res.headersSent)end(400)}
  });
  server.listen(port,'127.0.0.1');await once(server,'listening');
  return {
    port:server.address().port,
    online(){return [...sources].filter(([,source])=>!offline(source)).map(([app])=>app)},
    rows(){
      return [...sources].flatMap(([app,s])=>s.rows.map(row=>({...row,app,state:offline(s)?'unknown':row.state})))
        .sort((a,b)=>priority.indexOf(a.state)-priority.indexOf(b.state));
    },
    close(){return new Promise(resolve=>{server.close(resolve);server.closeAllConnections()})}
  };
}
