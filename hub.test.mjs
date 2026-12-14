import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {listen, render} from './hub.mjs';
import bridge from './bridge.cjs';

const keys = () => ({pi: randomBytes(32).toString('hex'), dsh: randomBytes(32).toString('hex')});
const row = {sessionId:'same', turnId:'1', state:'running', title:'打包', project:'Alpha'};
async function setup(t) {
  let now = Date.now();
  const auth = keys();
  const hub = await listen({keys:auth, port:0, now:()=>now});
  const links=[];
  t.after(async()=>{ await Promise.all(links.map(l=>l.close())); await hub.close(); });
  function link(app, send, key=auth[app]) {
    const l=bridge.connect(app,send,{port:hub.port,key,heartbeatMs:60000});
    links.push(l); return l;
  }
  return {hub,link,advance:ms=>{now+=ms;}};
}

test('two clients share a loopback hub, namespaced by app, green clears automatically', async t=>{
  const {hub,link}=await setup(t);
  const pi=link('pi'), dsh=link('dsh');
  pi.set({...row,state:'completed'}); dsh.set({...row,state:'approval'});
  await Promise.all([pi.flush(),dsh.flush()]);
  assert.equal(hub.rows().length,2);
  const output=render(hub.rows());
  assert.match(output,/PI-Desktop.*Alpha.*打包.*🟢 已完成/);
  assert.match(output,/DeepSeek Harness.*等待授权/);
  pi.set({...row,turnId:'2'}); await pi.flush();
  assert.doesNotMatch(render(hub.rows()),/已完成/);
  assert.equal(hub.rows().find(x=>x.app==='pi').state,'running');
  await dsh.close();
  assert.equal(hub.rows().find(x=>x.app==='dsh').state,'unknown');
  assert.equal(hub.rows().find(x=>x.app==='pi').state,'running');
});

test('removing a completed conversation removes it from the hub', async t=>{
  const {hub,link}=await setup(t);
  const pi=link('pi');
  pi.set({...row,state:'completed'});
  await pi.flush();
  assert.equal(hub.rows().length,1);
  pi.remove(row.sessionId);
  await pi.flush();
  assert.deepEqual(hub.rows(),[]);
});

test('key mismatch, unsigned writes and replay cannot overwrite a newer snapshot',async t=>{
  const {hub,link}=await setup(t); const sent=[];
  const send=async req=>{sent.push(req);return (await fetch(req.url,{...req,method:'POST'})).status};
  const pi=link('pi',send); pi.set(row); await pi.flush(); const old=sent.at(-1);
  pi.set({...row,state:'failed'}); await pi.flush();
  assert.equal((await fetch(old.url,{method:'POST',headers:old.headers,body:old.body})).status,409);
  assert.equal((await fetch(old.url,{method:'POST',body:old.body})).status,401);
  const bad=link('dsh',send,keys().pi); bad.set(row); assert.equal(await bad.flush(),false);
  assert.deepEqual(hub.rows().map(x=>x.state),['failed']);
});

test('offline, heartbeat recovery, conflicting runtime and fresh replacement after expiry',async t=>{
  const {hub,link,advance}=await setup(t); const pi=link('pi');
  pi.set({...row,state:'completed'}); await pi.flush();
  advance(13000); assert.equal(hub.rows()[0].state,'unknown');
  await pi.flush(); assert.equal(hub.rows()[0].state,'completed');
  const replacement=link('pi');replacement.set({...row,turnId:'2'});
  assert.equal(await replacement.flush(),false);
  advance(13000); assert.equal(await replacement.flush(),true);
  assert.equal(hub.rows()[0].turnId,'2');
  advance(13000); assert.equal(await pi.flush(),false);
});

test('no prompt, raw path or terminal control bytes transmitted; invalid states rejected',async t=>{
  const {hub,link}=await setup(t); const bodies=[];
  const p=link('pi',async req=>{bodies.push(req.body);return (await fetch(req.url,{...req,method:'POST'})).status});
  p.set({...row,project:'C:\\Private\\Alpha',title:'标题\x1b[2J\n伪造',prompt:'SECRET_CONTENT',arbitrary:'unsafe'});
  await p.flush();assert.doesNotMatch(bodies.join(''),/SECRET_CONTENT|Private|unsafe|u001b/);
  assert.equal(hub.rows()[0].project,'Alpha');assert.doesNotMatch(hub.rows()[0].title,/[\x00-\x1f]/);
  assert.throws(()=>p.set({...row,state:'other'}));
  assert.throws(()=>bridge.connect('pi',null,{key:'short'}));
});

test('failed delivery resynchronises on next flush and in-flight changes survive',async t=>{
  const {hub,link}=await setup(t);let fail=true;
  const p=link('pi',async req=>{if(fail)throw Error('offline');return (await fetch(req.url,{...req,method:'POST'})).status});
  p.set(row);assert.equal(await p.flush(),false);fail=false;
  const sending=p.flush();p.set({...row,state:'question'});await sending;await p.flush();
  assert.match(render(hub.rows()),/等待回答/);
});
