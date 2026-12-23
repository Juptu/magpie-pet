import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {request as httpRequest} from 'node:http';
import {spawn} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempDisposableSync,writeFileSync,readFileSync} from 'node:fs';
import bridge from './bridge.cjs';
import {build,newKeys} from './build.mjs';
import * as pluginService from './plugin/service.mjs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPetService} from './plugin/service.mjs';
import {openDesktop} from './desktop.mjs';
import {createServer} from 'node:net';

async function client(service){
  const base=`http://127.0.0.1:${service.port}/`;
  const page=await fetch(base);
  assert.equal(page.status,200);
  const token=(await page.text()).match(/name="pet-key" content="([a-f0-9]+)"/)[1];
  return {
    base, token,
    request:(path,method='GET',extra={})=>fetch(base+path,{method,headers:{authorization:`Bearer ${token}`,...extra}}),
    async status(){return (await this.request('api/status')).json()}
  };
}
function rawStatus(service,headers={}){
  return new Promise((resolve,reject)=>{
    const req=httpRequest({hostname:'127.0.0.1',port:service.port,path:'/',headers},res=>{res.resume();res.once('end',()=>resolve(res.statusCode))});
    req.once('error',reject);req.end();
  });
}

test('page service rejects unrelated hosts/origins and unauthenticated commands',async t=>{
  const service=await createPetService({port:0});t.after(()=>service.close());
  const c=await client(service);
  assert.equal((await fetch(c.base+'api/open',{method:'POST'})).status,401);
  assert.equal((await c.request('api/open','POST',{origin:'https://unrelated.example'})).status,403);
  assert.equal(await rawStatus(service,{host:'unrelated.example'}),403);
  assert.equal((await c.request('api/open')).status,405);
  assert.equal((await fetch(c.base,{headers:{'sec-fetch-mode':'cors',origin:'https://unrelated.example'}})).status,403);
  const hostile=await fetch(c.base+'?uiOrigin=https://attacker.example');
  assert.equal(hostile.status,200);
  assert.match(hostile.headers.get('content-security-policy'),/script-src 'self'/);
  assert.doesNotMatch(hostile.headers.get('content-security-policy'),/attacker\.example/);
  assert.equal((await fetch(c.base+'../package.json')).status,404);
  assert.equal((await c.status()).state,'stopped');
});

test('sandboxed Magpie page gets an explicit CSP origin and a working authenticated CORS preflight',async t=>{
  const service=await createPetService({...fixture(t),port:0});t.after(()=>service.close());
  const c=await client(service),origin=c.base.slice(0,-1);
  const page=await fetch(c.base+'?uiOrigin='+encodeURIComponent(origin));
  assert.equal(page.status,200);
  const csp=page.headers.get('content-security-policy');
  for(const directive of ['script-src','style-src','img-src','connect-src']){
    const rule=csp.split(';').map(part=>part.trim()).find(part=>part.startsWith(directive+' '));
    assert.ok(rule?.includes(origin),`${directive} must allow the concrete service origin`);
  }
  const preflight=await fetch(c.base+'api/status',{method:'OPTIONS',headers:{
    origin:'null','access-control-request-method':'GET','access-control-request-headers':'authorization'
  }});
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get('access-control-allow-origin'),'null');
  assert.match(preflight.headers.get('access-control-allow-headers'),/authorization/i);
  assert.match(preflight.headers.get('access-control-allow-methods'),/GET/);
  const status=await c.request('api/status','GET',{origin:'null'});
  assert.equal(status.status,200);
  assert.equal(status.headers.get('access-control-allow-origin'),'null');
  assert.match(status.headers.get('vary'),/Origin/i);
  const boot=readFileSync(new URL('./plugin/page/boot.js',import.meta.url),'utf8');
  assert.match(boot,/searchParams\.set\(['"]uiOrigin['"],\s*target\.origin\)/);
});

test('concurrent open is idempotent; manual close and service shutdown release the owned window',async t=>{
  let resolveDone,opens=0,closes=0;
  const service=await createPetService({port:0,platform:'win32',
    createSource:()=>({summary:()=> '近 30 分钟无记录',rows:()=>[],close:async()=>{}}),
    openWindow:()=>{
      opens++;
      const done=new Promise(resolve=>resolveDone=resolve);
      return {ready:Promise.resolve(),done,stop:async()=>{closes++;resolveDone();await done}};
    }});
  t.after(()=>service.close());
  const c=await client(service);
  const responses=await Promise.all([c.request('api/open','POST'),c.request('api/open','POST')]);
  assert.ok(responses.every(r=>r.status===200));
  assert.equal(opens,1);
  assert.partialDeepStrictEqual(await c.status(),{state:'running',summary:'近 30 分钟无记录',count:0,error:''});
  resolveDone();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal((await c.status()).state,'stopped');
  await c.request('api/open','POST');
  await c.request('api/close','POST');
  assert.equal((await c.status()).state,'stopped');
  assert.equal(closes,1);
  await c.request('api/open','POST');
  await service.close();
  assert.equal(closes,2);
  await assert.rejects(fetch(c.base));
});

test('open requested during a startup close waits and opens a fresh window',async t=>{
  let resolveReady,startedResolve,opens=0,stops=0;
  const started=new Promise(resolve=>startedResolve=resolve);
  const service=await createPetService({port:0,platform:'win32',
    createSource:()=>({summary:()=> '近 30 分钟无记录',rows:()=>[],close:async()=>{}}),
    openWindow:()=>{
      opens++;
      let resolveDone;const done=new Promise(resolve=>resolveDone=resolve);
      let ready=Promise.resolve();
      if(opens===1){ready=new Promise(resolve=>resolveReady=resolve);startedResolve()}
      return {ready,done,stop:async()=>{stops++;resolveDone()}};
    }});
  t.after(()=>service.close());
  const first=service.open();await started;
  const closing=service.stop();
  const second=service.open();
  resolveReady();
  await Promise.all([first,closing,second]);
  assert.equal(opens,2);
  assert.equal(stops,1);
  assert.equal(service.status().state,'running');
});

test('failed window startup is reported without leaking native diagnostics and can retry',async t=>{
  let fail=true;
  const service=await createPetService({port:0,platform:'win32',
    createSource:()=>({summary:()=>'',rows:()=>[],close:async()=>{}}),
    openWindow:()=>{
      if(fail){fail=false;throw Error('private C:\\secret sk-private')}
      let resolve;const done=new Promise(r=>resolve=r);
      return {ready:Promise.resolve(),done,stop:async()=>resolve()};
    }});
  t.after(()=>service.close());
  const c=await client(service);
  const failed=await c.request('api/open','POST');
  assert.equal(failed.status,503);
  const result=await c.status();
  assert.equal(result.state,'error');
  assert.doesNotMatch(JSON.stringify(result),/secret|private|sk-/);
  assert.equal((await c.request('api/open','POST')).status,200);
  assert.equal((await c.status()).state,'running');
});

test('plugin host exits and releases its port when its parent lifeline ends',{timeout:12000},async t=>{
  const child=spawn(process.execPath,['plugin/host.mjs','0'],{stdio:['pipe','pipe','pipe'],windowsHide:true});
  t.after(()=>{if(child.exitCode===null)child.kill()});
  let output='';
  const ready=new Promise((resolve,reject)=>{
    child.on('error',reject);
    child.stdout.on('data',chunk=>{output+=chunk;if(output.includes('\n'))resolve(JSON.parse(output.split('\n')[0]))});
    child.once('exit',code=>reject(Error(`host exited ${code}`)));
  });
  const {port}=await ready;
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/ping`)).status,200);
  const exited=once(child,'exit');
  child.stdin.end();
  assert.equal((await exited)[0],0);
  await assert.rejects(fetch(`http://127.0.0.1:${port}/api/ping`));
});

test('Magpie entry returns hooks only after its child service starts and tears it down on host exit',{timeout:15000},async t=>{
  const probe=createServer();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));
  const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
  const entry=new URL('./plugin/index.mjs',import.meta.url).href;
  const script=`import plugin from ${JSON.stringify(entry)}; await plugin.server({}, {port:Number(process.argv[1])}); console.log('ready'); process.stdin.resume(); process.stdin.once('end',()=>process.exit(0));`;
  const parent=spawn(process.execPath,['--input-type=module','-e',script,String(port)],{stdio:['pipe','pipe','pipe'],windowsHide:true});
  t.after(()=>{if(parent.exitCode===null)parent.kill()});
  let output='';
  const ready=new Promise((resolve,reject)=>{
    parent.stdout.on('data',chunk=>{output+=chunk;if(output.includes('\n'))resolve()});
    parent.stderr.on('data',chunk=>{output+=chunk});
    parent.once('error',reject);parent.once('exit',code=>reject(Error(`plugin host exited ${code}: ${output}`)));
  });
  await ready;
  assert.match(output,/ready/);
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/ping`)).status,200);
  const exited=once(parent,'exit');parent.stdin.end();
  assert.equal((await exited)[0],0);
  const deadline=Date.now()+5000;
  while(Date.now()<deadline){
    try{await fetch(`http://127.0.0.1:${port}/api/ping`)}catch{return}
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  assert.fail('plugin child service kept its port after host exit');
});

test('a busy page port is not reported as a ready plugin service',async t=>{
  const blocker=createServer();await new Promise(resolve=>blocker.listen(0,'127.0.0.1',resolve));
  const port=blocker.address().port;
  const child=spawn(process.execPath,['plugin/host.mjs',String(port)],{stdio:['pipe','pipe','pipe'],windowsHide:true});
  t.after(async()=>{if(child.exitCode===null){child.stdin.end();await once(child,'exit')}await new Promise(resolve=>blocker.close(resolve))});
  let output='';child.stdout.on('data',chunk=>output+=chunk);
  await new Promise(resolve=>setTimeout(resolve,250));
  assert.equal(output,'');
  const exited=once(child,'exit');child.stdin.end();assert.equal((await exited)[0],0);
});

test('installed service controller opens the real compact WPF window and closes it',{skip:process.platform!=='win32',timeout:35000},async t=>{
  const temp=mkdtempDisposableSync(join(tmpdir(),'magpie-plugin-'));t.after(()=>temp.remove());
  const service=await createPetService({port:0,
    openWindow:options=>{
      const view=openDesktop({...options,output:temp.path});
      assert.ok(view.ready instanceof Promise,'native readiness required');
      return view;
    },
    createSource:()=>({summary:()=> '近 30 分钟无记录',rows:()=>[],close:async()=>{}})});
  t.after(()=>service.close());
  const c=await client(service);
  assert.equal((await c.request('api/open','POST', {origin:'null'})).status,200);
  assert.equal((await c.status()).state,'running');
  assert.equal((await c.request('api/close','POST')).status,200);
  assert.equal((await c.status()).state,'stopped');
});

const stubUsage=()=>({summary:()=> '近 30 分钟无记录',rows:()=>[
  {app:'pi',state:'httpOk',sessionId:'request-id'},
  {app:'codex',state:'httpError',sessionId:'gateway-id'}
],close:async()=>{}});
async function freePort(){
  const server=createServer();server.listen(0,'127.0.0.1');await once(server,'listening');
  const port=server.address().port;await new Promise(resolve=>server.close(resolve));return port;
}
function fixture(t){
  const dir=mkdtempDisposableSync(join(tmpdir(),'pet-plugin-'));t.after(()=>dir.remove());
  return {pairFile:join(dir.path,'hub.json'),settingsFile:join(dir.path,'startup.json')};
}
function fakeWindow(){
  const {promise:done,resolve}=Promise.withResolvers();
  return {ready:Promise.resolve(),done,async stop(){resolve()}};
}
test('merged plugin receives signed snapshots, keeps gateway rows separate and frees hub on manual exit',async t=>{
  const paths=fixture(t),keys=newKeys(),port=await freePort();
  writeFileSync(paths.pairFile,JSON.stringify({keys,port}));
  let source,view;
  const service=await createPetService({...paths,port:0,platform:'win32',usage:stubUsage,
    openWindow:({hub})=>{source=hub;return view=fakeWindow()}});
  t.after(()=>service.close());
  await service.open();
  assert.equal(service.status().hub,'listening');
  const links=['pi','dsh'].map(app=>bridge.connect(app,undefined,{port,key:keys[app]}));
  t.after(()=>Promise.all(links.map(link=>link.close())));
  for(const [i,link] of links.entries()){
    link.set({sessionId:'secret-session',turnId:'secret-turn',project:'PrivateProject',state:i?'question':'running'});
    assert.equal(await link.flush(),true);
  }
  assert.deepEqual(source.rows().map(r=>r.state),['question','running','httpError']);
  const c=await client(service),report=await c.status();
  assert.deepEqual(report.clients,{pi:{online:true,count:1},dsh:{online:true,count:1}});
  assert.deepEqual(report.taskClients,[
    {id:'dsh',label:'DSH',count:1,statuses:{question:1},online:true},
    {id:'codex',label:'Codex',count:1,statuses:{httpError:1},online:false},
    {id:'pi',label:'PI',count:1,statuses:{running:1},online:true}
  ]);
  assert.doesNotMatch(JSON.stringify(report),/secret|PrivateProject|gateway-id|[a-f0-9]{64}/);
  await links[0].close();assert.equal(source.rows().find(r=>r.app==='pi').state,'unknown');
  await view.stop();await service.stop();
  assert.equal(service.status().state,'stopped');
  await service.open();assert.equal(service.status().hub,'listening');
  await service.close();assert.equal(await links[1].flush(),false);
});

test('unpaired, malformed and busy hub keep gateway available and expose a safe diagnostic',async t=>{
  const paths=fixture(t),port=await freePort();
  const server=createServer();server.listen(port,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
  const service=await createPetService({...paths,port:0,platform:'win32',usage:stubUsage,openWindow:fakeWindow});
  t.after(()=>service.close());
  for(const [expected,content] of [['unpaired'],['invalid','private-path'],['busy',JSON.stringify({keys:newKeys(),port})]]){
    if(content)writeFileSync(paths.pairFile,content);
    await service.open();assert.equal(service.status().hub,expected);
    assert.equal(service.status().count,2);assert.doesNotMatch(JSON.stringify(service.status()),/private-path/);
    await service.stop();
  }
});

test('autostart is opt-in, persists across plugin restarts and does not reopen after manual close',async t=>{
  const paths=fixture(t),options={...paths,port:0,platform:'win32',usage:stubUsage,openWindow:fakeWindow};
  let service=await createPetService(options);t.after(()=>service.close());
  const c=await client(service);assert.equal((await c.status()).autoStart,false);
  assert.equal((await fetch(c.base+'api/autostart/on',{method:'POST'})).status,401);
  assert.equal((await c.request('api/autostart/on','POST')).status,200);
  assert.deepEqual(JSON.parse(readFileSync(paths.settingsFile)),{autoStart:true,character:'both',titleMode:'session'});
  assert.equal(service.status().state,'stopped');await service.close();
  service=await createPetService(options);await service.open();
  assert.equal(service.status().autoStart,true);assert.equal(service.status().state,'running');
  await service.stop();assert.equal(service.status().state,'stopped');
  await (await client(service)).request('api/autostart/off','POST');await service.close();
  service=await createPetService(options);assert.equal(service.status().state,'stopped');
  assert.equal(service.status().autoStart,false);
});

test('an opted-in service opens the pet automatically and reports a save failure without changing the switch',async t=>{
  const paths=fixture(t),missing=join(paths.settingsFile,'..','blocked');
  mkdirSync(missing);mkdirSync(join(missing,'magpie.json'));
  let opens=0;
  const blocked=await createPetService({...paths,settingsFile:join(missing,'magpie.json'),port:0,
    platform:'win32',usage:stubUsage,openWindow:()=>{opens++;return fakeWindow()}});
  t.after(()=>blocked.close());
  const failure=await (await client(blocked)).request('api/autostart/on','POST');
  assert.equal(failure.status,503);assert.equal((await failure.json()).autoStart,false);
  assert.match(blocked.status().settingsError,/无法保存/);assert.equal(opens,0);

  mkdirSync(join(missing,'allowed'));
  writeFileSync(join(missing,'allowed','magpie.json'),JSON.stringify({autoStart:true}));
  const service=await createPetService({...paths,settingsFile:join(missing,'allowed','magpie.json'),port:0,
    platform:'win32',usage:stubUsage,openWindow:()=>{opens++;return fakeWindow()}});
  t.after(()=>service.close());
  const deadline=Date.now()+1000;
  while(service.status().state!=='running'&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(service.status().state,'running');assert.equal(opens,1);
  await service.stop();assert.equal(service.status().state,'stopped');assert.equal(opens,1);
});

test('authenticated page imports an existing pairing without echoing it and applies the new pairing when running',async t=>{
  const paths=fixture(t),keys=newKeys(),port=await freePort();
  const service=await createPetService({...paths,port:0,platform:'win32',usage:stubUsage,openWindow:fakeWindow});
  t.after(()=>service.close());
  const c=await client(service);
  const post=value=>fetch(c.base+'api/pair',{method:'POST',
    headers:{authorization:`Bearer ${c.token}`,'content-type':'application/json'},body:JSON.stringify(value)});
  assert.equal((await fetch(c.base+'api/pair',{method:'POST',
    headers:{'content-type':'application/json'},body:JSON.stringify({keys,port})})).status,401);
  assert.equal((await c.request('api/pair','POST')).status,415);
  assert.equal((await post({keys:{pi:keys.pi},port})).status,400);
  assert.equal(existsSync(paths.pairFile),false);
  const imported=await post({keys,port,unused:'must not be copied'});
  assert.equal(imported.status,200);
  assert.equal((await imported.json()).imported,true);
  assert.deepEqual(JSON.parse(readFileSync(paths.pairFile,'utf8')),{keys,port});
  await service.open();
  assert.equal(service.status().hub,'listening');
  const secondPort=await freePort(),secondKeys=newKeys();
  const swapped=await post({keys:secondKeys,port:secondPort});
  assert.equal(swapped.status,200);
  const report=await swapped.json();
  assert.equal(report.imported,true);assert.equal(report.state,'running');assert.equal(report.hub,'listening');
  assert.doesNotMatch(JSON.stringify(report),new RegExp(secondKeys.pi));
  assert.deepEqual(JSON.parse(readFileSync(paths.pairFile,'utf8')),{keys:secondKeys,port:secondPort});
  assert.equal((await fetch(`http://127.0.0.1:${secondPort}/`)).status,404);
  await assert.rejects(fetch(`http://127.0.0.1:${port}/`));
});

test('Magpie page declares Mili icon and serves the same PNG to the browser',async t=>{
  const manifest=JSON.parse(readFileSync(new URL('./package.json',import.meta.url),'utf8'));
  const iconPath=manifest.magpie.page.icon;
  assert.equal(iconPath,'plugin/ui/icon.png');
  const bytes=readFileSync(new URL('./'+iconPath,import.meta.url));
  assert.deepEqual([...bytes.subarray(0,8)],[137,80,78,71,13,10,26,10]);
  assert.equal(bytes.readUInt32BE(16),512);assert.equal(bytes.readUInt32BE(20),512);
  const service=await createPetService({...fixture(t),port:0});t.after(()=>service.close());
  const c=await client(service);
  const response=await fetch(c.base+'icon.png');
  assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'image/png');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
  const html=await (await fetch(c.base)).text();
  assert.match(html,/<link rel="icon" href="icon\.png" type="image\/png">/);
});

test('release version is injected into the page and generated PI bundle',async t=>{
  const packageManifest=JSON.parse(readFileSync(new URL('./package.json',import.meta.url),'utf8'));
  const service=await createPetService({...fixture(t),port:0});t.after(()=>service.close());
  const html=await (await fetch(`http://127.0.0.1:${service.port}/`)).text();
  assert.ok(html.includes(`<span class="version">${packageManifest.version}</span>`));
  assert.doesNotMatch(html,/__PET_VERSION__|0\.8\.4/);
  const target=mkdtempDisposableSync(join(tmpdir(),'pet-build-'));t.after(()=>target.remove());
  const generated=build(target.path,newKeys(),48736);
  assert.equal(generated.version,packageManifest.version);
  assert.equal(JSON.parse(readFileSync(join(target.path,'pi','manifest.json'))).version,packageManifest.version);
});

test('character choice persists, switches the live window and survives autostart saves',async t=>{

  const paths=fixture(t);
  let openedWith,switchedTo;
  const options={...paths,port:0,platform:'win32',usage:stubUsage,
    openWindow:opts=>{openedWith=opts;const view=fakeWindow();
      view.setCharacter=id=>{switchedTo=id};return view}};
  let service=await createPetService(options);t.after(()=>service.close());
  const c=await client(service);
  assert.equal((await c.status()).character,'both');
  assert.equal((await fetch(c.base+'api/character/xigua',{method:'POST'})).status,401);
  assert.equal((await c.request('api/character/nope','POST')).status,404);
  assert.equal((await c.request('api/character/xigua')).status,405);
  await service.open();
  assert.equal(openedWith.character,'both');
  const chosen=await c.request('api/character/xigua','POST');
  assert.equal(chosen.status,200);
  assert.equal((await chosen.json()).character,'xigua');
  assert.equal(switchedTo,'xigua');
  assert.deepEqual(JSON.parse(readFileSync(paths.settingsFile)),
    {autoStart:false,character:'xigua',titleMode:'session'});
  // Saving autostart must not erase the character, and vice versa.
  await c.request('api/autostart/on','POST');
  assert.deepEqual(JSON.parse(readFileSync(paths.settingsFile)),
    {autoStart:true,character:'xigua',titleMode:'session'});
  await service.stop();await service.close();
  service=await createPetService(options);
  assert.equal(service.status().character,'xigua');
  assert.equal(service.status().autoStart,true);
  await service.open();
  assert.equal(openedWith.character,'xigua');
  // Right-click switching in the native window reports back through onCharacter.
  openedWith.onCharacter('both');
  const deadline=Date.now()+1000;
  while(JSON.parse(readFileSync(paths.settingsFile)).character!=='both'&&Date.now()<deadline)
    await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(service.status().character,'both');
  assert.deepEqual(JSON.parse(readFileSync(paths.settingsFile)),
    {autoStart:true,character:'both',titleMode:'session'});
});

import {runInNewContext} from 'node:vm';

class PanelTestElement {
  constructor(){
    this.listeners=new Map();this.attributes={};this.dataset={};this.style={};
    this.hidden=false;this.disabled=false;this.value='';this.files=[];
    this.children=[];this._text='';this.classList={
      values:new Set(),
      add:(...names)=>names.forEach(name=>this.classList.values.add(name)),
      remove:(...names)=>names.forEach(name=>this.classList.values.delete(name)),
      contains:name=>this.classList.values.has(name),
      toggle:(name,force)=>{
        const enabled=force===undefined?!this.classList.values.has(name):Boolean(force);
        if(enabled)this.classList.values.add(name);else this.classList.values.delete(name);
        return enabled;
      }
    };
  }
  addEventListener(type,callback){
    const callbacks=this.listeners.get(type)||[];callbacks.push(callback);this.listeners.set(type,callbacks);
  }
  click(){for(const callback of this.listeners.get('click')||[])callback({target:this})}
  setAttribute(name,value){this.attributes[name]=String(value)}
  append(...nodes){this.children.push(...nodes)}
  replaceChildren(...nodes){this.children=[...nodes];this._text=''}
  set textContent(value){this._text=String(value);this.children=[]}
  get textContent(){return this._text}
}

function createPanelHarness(){
  const ids=['state','summary','error','open','close','autostart','auto-label','hub-state',
    'display-count','reading','diagnostic-note','settings-error','pair-file','pair-message',
    'task-clients','gateway-count','gateway-clients'];
  const elements=Object.fromEntries(ids.map(id=>[id,new PanelTestElement()]));
  const characters=['mili','xigua','both'].map(character=>{
    const el=new PanelTestElement();el.dataset.character=character;return el;
  });
  const titles=['session','turn'].map(title=>{
    const el=new PanelTestElement();el.dataset.title=title;return el;
  });
  const preview={mili:new PanelTestElement(),xigua:new PanelTestElement()};
  const catWrap=new PanelTestElement(),fileButton=new PanelTestElement(),version=new PanelTestElement();
  const calls=[];
  let interval;
  const document={
    documentElement:{dataset:{}},
    getElementById:id=>elements[id],
    querySelector(selector){
      if(selector==='meta[name="pet-key"]')return {content:'panel-test-key'};
      if(selector==='.pet-mili')return preview.mili;
      if(selector==='.pet-xigua')return preview.xigua;
      if(selector==='.cat-wrap')return catWrap;
      if(selector==='.file-button')return fileButton;
      if(selector==='.version')return version;
      return null;
    },
    querySelectorAll(selector){
      if(selector==='.character-option:not(.title-option)')return characters;
      if(selector==='.title-option')return titles;
      if(selector==='.pet')return [];
      return [];
    },
    createElement:()=>new PanelTestElement()
  };
  const context={
    document,location:{search:'',reload(){}},URLSearchParams,sessionStorage:{getItem(){return null},setItem(){}},
    fetch:(path,options={})=>{
      const pending=Promise.withResolvers();
      const call={path,options,...pending};calls.push(call);return pending.promise;
    },
    setInterval:(callback,delay)=>{interval={callback,delay};return 1},
    setTimeout,clearTimeout,Math
  };
  const source=readFileSync(new URL('./plugin/ui/app.js',import.meta.url),'utf8');
  runInNewContext(source,context,{filename:'plugin/ui/app.js'});
  return {elements,characters,titles,calls,get interval(){return interval}};
}

function panelStatus(overrides={}){
  return {state:'stopped',character:'mili',titleMode:'session',summary:'initial service status',
    count:0,counts:{live:0,gateway:0},taskClients:[],gatewayClients:[],clients:{},...overrides};
}
function resolvePanelCall(call,data,status=200){
  call.resolve({ok:status>=200&&status<300,json:async()=>data});
}
const flushPanel=async()=>{await new Promise(resolve=>setImmediate(resolve));await new Promise(resolve=>setImmediate(resolve))};

test('panel commands show immediate open/close progress and prevent duplicate POSTs until service status returns',async()=>{
  const panel=createPanelHarness();
  resolvePanelCall(panel.calls[0],panelStatus());await flushPanel();
  const stoppedText=panel.elements.state.textContent;
  panel.elements.open.click();
  assert.equal(panel.calls.length,2);
  assert.equal(panel.calls[1].path,'api/open');
  assert.equal(panel.calls[1].options.method,'POST');
  const openingText=panel.elements.state.textContent;
  assert.match(openingText,/\u6b63\u5728\u6253\u5f00/);
  assert.notEqual(openingText,stoppedText);
  assert.equal(panel.elements.open.disabled,true);
  panel.elements.open.click();
  assert.equal(panel.calls.length,2,'duplicate open during a pending request must not POST again');
  resolvePanelCall(panel.calls[1],panelStatus({state:'starting',summary:'service acknowledged startup'}));
  await flushPanel();
  assert.equal(panel.elements.summary.textContent,'service acknowledged startup');
  assert.notEqual(panel.elements.state.textContent,openingText,'the pending label must be replaced by returned service state');

  panel.elements.close.click();
  assert.equal(panel.calls.length,3);
  assert.equal(panel.calls[2].path,'api/close');
  assert.equal(panel.calls[2].options.method,'POST');
  const closingText=panel.elements.state.textContent;
  assert.match(closingText,/\u6b63\u5728\u5173\u95ed/);
  panel.elements.close.click();
  assert.equal(panel.calls.length,3,'duplicate close during a pending request must not POST again');
  resolvePanelCall(panel.calls[2],panelStatus({state:'stopped',summary:'service acknowledged shutdown'}));
  await flushPanel();
  assert.equal(panel.elements.summary.textContent,'service acknowledged shutdown');
  assert.equal(panel.elements.state.textContent,stoppedText);
  assert.equal(panel.elements.open.disabled,false);
  assert.equal(panel.elements.close.disabled,true);
});

test('panel keeps a safe startup error and permits a later open retry',async()=>{
  const panel=createPanelHarness();
  resolvePanelCall(panel.calls[0],panelStatus());await flushPanel();
  panel.elements.open.click();
  resolvePanelCall(panel.calls[1],panelStatus({state:'error',error:'safe startup failure',summary:'startup failed'}),503);
  await flushPanel();
  assert.equal(panel.elements.error.textContent,'safe startup failure');
  assert.equal(panel.elements.error.hidden,false);
  assert.equal(panel.elements.open.disabled,false);
  assert.equal(panel.elements.close.disabled,true);
  panel.elements.open.click();
  assert.equal(panel.calls.length,3);
  assert.equal(panel.calls[2].path,'api/open');
  assert.match(panel.elements.state.textContent,/正在打开/);
  assert.equal(panel.elements.error.hidden,true,'a new retry must not leave the old failure visible');
  resolvePanelCall(panel.calls[2],panelStatus({state:'running',error:'',summary:'service confirmed running'}));
  await flushPanel();
  assert.equal(panel.elements.summary.textContent,'service confirmed running');
  assert.equal(panel.elements.error.hidden,true);
});

test('panel stays disconnected until its two-second background refresh succeeds, then accepts commands',async()=>{
  const panel=createPanelHarness();
  assert.equal(panel.calls[0].path,'api/status');
  assert.equal(panel.interval.delay,2000);
  panel.calls[0].reject(Error('offline'));await flushPanel();
  assert.equal(panel.elements.open.disabled,true);
  panel.interval.callback();
  assert.equal(panel.calls.length,2);
  assert.equal(panel.calls[1].path,'api/status');
  resolvePanelCall(panel.calls[1],panelStatus());await flushPanel();
  assert.equal(panel.elements.open.disabled,false);
  panel.elements.open.click();
  assert.equal(panel.calls.length,3);
  assert.equal(panel.calls[2].path,'api/open');
});

test('panel does not overlap slow background status refreshes',async()=>{
  const panel=createPanelHarness();
  assert.equal(panel.calls.length,1);
  panel.interval.callback();
  assert.equal(panel.calls.length,1,'a second poll must wait while the first status request is pending');
  resolvePanelCall(panel.calls[0],panelStatus());await flushPanel();
  panel.interval.callback();
  assert.equal(panel.calls.length,2);
  resolvePanelCall(panel.calls[1],panelStatus({state:'running'}));await flushPanel();
  assert.match(panel.elements.state.textContent,/已在桌面陪伴/);
});
