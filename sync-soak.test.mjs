// node --test sync-soak.test.mjs. Accelerate the two bridge clocks only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as settle} from 'node:timers/promises';
import bridge from './bridge.cjs';
import {newKeys} from './build.mjs';
import {listen} from './hub.mjs';

test('eight virtual hours: repeated PI loss, DSH isolation and latest snapshot recovery', async t=>{
  const keys=newKeys(), start=Date.now();
  t.mock.timers.enable({apis:['Date','setInterval','setTimeout'],now:start});
  const hub=await listen({keys,port:0,now:()=>Date.now()});
  let interrupted=false, lost=0, accepted=0, recoveries=0;
  const pending=[];
  function source(app) {
    return bridge.connect(app,req=>{
      if(interrupted && app==='pi'){lost++;throw Error('PI offline')}
      const delivery=fetch(req.url,{method:'POST',body:req.body,headers:req.headers,redirect:'error',signal:AbortSignal.timeout(3000)})
        .then(async r=>{await r.body?.cancel();assert.equal(r.status,204);accepted++;return r.status});
      pending.push(delivery);
      return delivery;
    },{port:hub.port,key:keys[app]});
  }
  const pi=source('pi'), dsh=source('dsh');
  t.after(async()=>{
    try {await Promise.all([pi.close(),dsh.close()]);await Promise.all(pending)}
    finally {await hub.close()}
  });
  const set=(link,n,state)=>link.set({sessionId:'same',turnId:String(n),state});
  let turn=0;
  set(dsh,1,'running');
  const steps=Math.ceil(8*3600000/3500);
  for(let i=0;i<steps;i++){
    const cycle=i%1000;
    interrupted=cycle>=500 && cycle<506;
    if(cycle===0 || cycle===501)set(pi,++turn,'running');
    if(cycle===503)set(pi,turn,'completed');
    if(cycle===504)set(pi,++turn,'failed');
    t.mock.timers.tick(3500);
    await settle();
    await Promise.all(pending.splice(0));
    await settle();
    const rows=hub.rows();
    assert.equal(rows.length,2);
    assert.equal(rows.find(r=>r.app==='dsh').state,'running');
    const current=rows.find(r=>r.app==='pi');
    const expired=cycle>=503 && cycle<506;
    assert.equal(current.state,expired?'unknown':cycle>=506?'failed':'running',`step ${i}`);
    assert.equal(hub.online().includes('pi'),!expired);
    if(!interrupted)assert.equal(current.turnId,String(turn));
    if(cycle===506)recoveries++;
  }
  assert.equal(recoveries,8);
  assert.ok(lost>=48);
  t.diagnostic(JSON.stringify({virtualSeconds:(Date.now()-start)/1000,steps,accepted,lost,recoveries}));
});
