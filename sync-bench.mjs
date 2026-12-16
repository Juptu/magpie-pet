// Windows / Node 24.2+. Run with node sync-bench.mjs. No installed plugins or user data.
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {copyFileSync, mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {build, newKeys, root} from './build.mjs';
import {listen} from './hub.mjs';

// Tag only frames already selected by the real refresh loop, after deduplication.
// The existing WPF evidence mode renders them offscreen and returns the text of the controls.
async function instrument(dir) {
  mkdirSync(join(dir,'native'));
  for (const file of ['native/start.ps1','native/PetWindow.cs','native/Pet2D.cs','native/cats.png','pets.mjs','solo.mjs','position.mjs','characters.mjs']) {
    copyFileSync(join(root,file),join(dir,file));
  }
  let src=readFileSync(join(root,'desktop.mjs'),'utf8');
  function insert(before,after) {
    assert.equal(src.split(before).length,2,'Desktop probe point changed: '+before);
    src=src.replace(before,after);
  }
  insert('function openDesktop({hub,','function openDesktop({onFrame,hub,');
  insert('child.stdin.write((probe?',"probe ??= 'natural'; child.stdin.write((probe?");
  insert('if(message.probe){','if(message.probe){ onFrame(message);');
  const entry=join(dir,'desktop.mjs');
  writeFileSync(entry,src,{flag:'wx'});
  return (await import(pathToFileURL(entry))).openDesktop;
}

const now=()=>performance.now();
const ms=value=>Math.round(value*10)/10;
const labels={running:'进行中',completed:'已完成',failed:'出错',unknown:'状态未知',question:'等待回答',approval:'等待授权'};
const samples={};
async function run(dir) {
  const openDesktop=await instrument(dir);
  const keys=newKeys();
  let hub=await listen({keys,port:0});
  const port=hub.port;
  const events=new EventEmitter(), bus=new EventEmitter();
  const id='sync-test', cwd='C:\\fixture\\测试项目', session={id,header:{id,cwd}};
  let piTurn=1, dshTurn=1, block=false, dropped=0, dispose, plugin, desktop;
  const state={running:true,active:true,queue:[],pendingInput:[],cursor:0};
  const ctx={
    effect(setup){dispose=setup()},
    on(name,fn){bus.on(name,fn);return ()=>bus.off(name,fn)},
    agents:{get:()=>({id,session})},
    sessionController:{list:async()=>({items:[{sessionId:id,cwd,running:state.running}]}),state:async()=>({...state})}
  };
  const saved=globalThis.pi;
  globalThis.pi={events,session:{getActive:async()=>({sessionId:id,projectPath:cwd,activeTurn:{turnId:String(piTurn)}})},
    net:{getCapabilities:async()=>({fetchRedirectModes:['error']}),fetch:async req=>{
      if(block){dropped++;throw Error('simulated loss')}
      assert.equal(req.url,`http://127.0.0.1:${port}/v1/snapshot`);
      const r=await fetch(req.url,{method:req.method,headers:req.headers,body:req.body,redirect:'error',signal:AbortSignal.timeout(req.timeoutMs)});
      await r.body?.cancel();return {status:r.status};
    }}};
  let frame, frameAt, frameNo=0, stopped;
  const piEvent=reason=>events.emit(reason?'session:turnEnded':'session:turnStarted',
    {sessionId:id,turnId:String(reason?piTurn:++piTurn),reason});
  function dshEvent(kind) {
    state.running=!kind;
    bus.emit('session/event',session,{type:kind?'turn/end':'turn/start',seq:++state.cursor,
      data:{turn:kind?dshTurn:++dshTurn,reason:kind?{kind}:undefined}});
  }
  async function expect(name,pi,dsh,act,timeout=6500) {
    const initial=frameNo, start=now();
    await act();
    let received;
    while(now()-start<timeout) {
      const rows=hub.rows();
      const matches=rows.length===2 && rows.some(r=>r.app==='pi'&&r.state===pi)&&rows.some(r=>r.app==='dsh'&&r.state===dsh);
      if(matches) received??=now();
      if(matches && frameNo>initial && frame.apps.join()==='PI,DSH' && frame.states.join()===[labels[pi],labels[dsh]].join()) {
        assert.deepEqual(frame.online.toSorted(),['dsh','pi'].filter(app=>(app==='pi'?pi:dsh)!=='unknown'));
        const sample={hub:ms(received-start),wpf:ms(frameAt-start)};
        (samples[name]??=[]).push(sample);
        console.log(name,pi,dsh,JSON.stringify(sample));
        return;
      }
      if(stopped)throw stopped;
      await delay(5);
    }
    throw Error(`Timeout ${name} ${pi}/${dsh}: ${JSON.stringify(hub.rows())} WPF=${frame?.states}`);
  }
  try {
    const manifest=build(dir,keys,port,false);
    assert.ok(!manifest.permissions.includes('desktop.control'));
    const dsh=await import(pathToFileURL(join(dir,'dsh','index.js')));
    plugin=createRequire(import.meta.url)(join(dir,'pi',manifest.main));
    // The test owns hub teardown because the listener is replaced mid-run.
    desktop=openDesktop({solo:true,output:dir,hub:{rows:()=>hub.rows(),online:()=>hub.online(),close(){}},
      onFrame(data){frame=data;frameAt=now();frameNo++}});
    desktop.done.then(()=>{stopped=Error('WPF stopped')},error=>{stopped=error});
    await expect('startup','running','running',async()=>{dsh.apply(ctx);await plugin.onLoad()},25000);
    for(let i=0;i<20;i++) {
      await delay((i*137)%350);
      await expect('event','completed','completed',()=>{piEvent('completed');dshEvent('completed')});
      await delay((17+i*103)%350);
      await expect('event','running','running',()=>{piEvent();dshEvent()});
    }
    for(let i=0;i<10;i++) {
      await delay((i*733)%1750);
      const pending=['question','approval','running'][i%3];
      await expect('poll','running',pending,()=>{state.pendingInput=pending==='running'?[]:[pending]});
    }
    await expect('lease','unknown','question',()=>{block=true;piEvent('error')},16000);
    assert.ok(dropped>=2);
    await expect('reconnect','failed','question',()=>{block=false});
    await expect('resume','running','question',()=>piEvent());
    await expect('unload','unknown','unknown',()=>Promise.all([plugin.onUnload(),dispose()]));
    assert.equal(bus.eventNames().length+events.eventNames().length,0);
    await expect('reload','running','question',async()=>{dsh.apply(ctx);await plugin.onLoad()});
    await hub.close();
    piEvent('completed');state.pendingInput=[];dshEvent('error');
    await delay(4000); // both updates and at least one heartbeat meet a closed port
    hub=await listen({keys,port});
    assert.equal(hub.rows().length,0);
    await expect('hubRestart','completed','failed',()=>{});
    // Simulate loss of the shutdown notification. The previous runtime still owns its lease.
    block=true;await plugin.onUnload();block=false;
    await expect('uncleanReload','running','failed',()=>{piTurn++;return plugin.onLoad()},18500);
    assert.equal(hub.rows().find(r=>r.app==='pi').turnId,String(piTurn));
    console.log({frameNo,dropped});
  } finally {
    try {
      await Promise.allSettled([plugin?.onUnload(),dispose?.()]);
      await desktop?.stop();
    } finally {
      await hub.close();
      if(saved===undefined)delete globalThis.pi;else globalThis.pi=saved;
    }
  }
  assert.equal(events.eventNames().length+bus.eventNames().length,0);
}

const dir=mkdtempDisposableSync(join(root,'.private-bench-'));
try {
  console.log(new Date().toISOString(),process.version,process.platform,'ms: hub observed every ~5ms, WPF offscreen PNG acknowledgement');
  await run(dir.path);
  for(const [name,group] of Object.entries(samples)) {
    const stats=field=>{
      const values=group.map(s=>s[field]).sort((a,b)=>a-b);
      return {p50:values[Math.ceil(values.length*.5)-1],p95:values[Math.ceil(values.length*.95)-1],max:values.at(-1)};
    };
    console.log(name,JSON.stringify({n:group.length,hub:stats('hub'),wpf:stats('wpf')}));
  }
  console.log('PASS',new Date().toISOString());
} finally {dir.remove()}
