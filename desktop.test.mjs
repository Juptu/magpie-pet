import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempDisposableSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {connect} from 'node:net';
import {openDesktop} from './desktop.mjs';
import {listen} from './hub.mjs';
import {newKeys} from './build.mjs';
import {runDemo} from './demo.mjs';
import bridge from './bridge.cjs';

const native={skip:process.platform!=='win32',timeout:35000};
function evidence(t){
  if(process.env.PET_TEST_OUTPUT)return process.env.PET_TEST_OUTPUT;
  const temp=mkdtempDisposableSync(join(tmpdir(),'magpie-pet-'));
  t.after(()=>temp.remove());
  return temp.path;
}
async function released(port){
  const socket=connect({port,host:'127.0.0.1'});
  const [error]=await once(socket,'error');
  assert.equal(error.code,'ECONNREFUSED');
}

test('live signed snapshots reach the native window; resizing, interaction, disconnect and close',native,async t=>{
  const output=evidence(t),keys=newKeys(),hub=await listen({keys,port:0});
  const links=['pi','dsh'].map(app=>bridge.connect(app,undefined,{port:hub.port,key:keys[app]}));
  const window=openDesktop({hub,output});
  t.after(async()=>{await window.stop();await Promise.all(links.map(link=>link.close()))});
  const empty=await window.probe('empty');
  assert.ok(empty.handle && empty.topmost && empty.transparent && empty.noActivate && empty.toolWindow);
  assert.equal(empty.taskbar,false);
  assert.equal(empty.count,5);
  assert.ok(empty.lessVisible&&empty.moreVisible);
  assert.deepEqual(empty.apps,Array(5).fill(''));
  assert.deepEqual(empty.online,[]);
  const row=(id,state)=>({sessionId:id,turnId:'private-turn',project:'C:\\private-parent\\工作台',title:'测试 <样例> & A',state});
  links[0].set(row('private-id','approval'));
  links[1].set(row('private-id','question'));
  for(const [id,state] of ['running','completed','failed','unknown'].entries())links[1].set(row(String(id),state));
  await Promise.all(links.map(link=>link.flush()));
  const full=await window.probe('live','pet');
  assert.deepEqual(full.states,['等待回答','等待授权','运行失败','运行中','已完成']);
  assert.deepEqual(full.apps,['DSH','PI','DSH','DSH','DSH']);
  assert.equal(full.more,1);
  assert.ok(full.heart && full.fits);
  assert.match(full.tip,/工作台.*测试 <样例> & A/s);
  assert.doesNotMatch(JSON.stringify(full),/private-|[a-f0-9]{64}/);
  assert.ok(readFileSync(join(output,'live.png')).length>5000);
  for(let i=0;i<4;i++)await window.probe('less'+i,'less');
  const one=await window.probe('one');
  assert.ok(one.fits && one.width<full.width);
  assert.equal(one.count,1);
  assert.equal(one.more,5);
  for(let k=0;k<2;k++){
    for(let i=k?5:1;i<256;i++)links[k].set(row('extra-'+i,'completed'));
  }
  await Promise.all(links.map(link=>link.flush()));
  const crowded=await window.probe('crowded');
  assert.equal(crowded.more,511);
  assert.ok(crowded.fits);
  await window.probe('plus','more');
  assert.equal((await window.probe('two')).count,2);
  await Promise.all(links.map(link=>link.close()));
  const offline=await window.probe('offline');
  assert.deepEqual(offline.states,['状态未知','状态未知']);
  assert.ok(offline.apps.every(app=>app==='PI'||app==='DSH'));
  assert.deepEqual(offline.online,[]);
  await window.probe('exit','exit');
  await window.done;
  await released(hub.port);
});

test('isolated collector demo uses the same WPF view, pauses, steps and exits on EOF',native,async t=>{
  const output=evidence(t),{frames}=await runDemo({detail:true});
  const window=openDesktop({frames,output,stepMs:60000});
  t.after(()=>window.stop());
  const start=await window.probe('demo','pause');
  assert.ok(start.demo && start.fits);
  assert.deepEqual(start.states.slice(0,2),['运行中','运行中']);
  await window.probe('next','next');
  const wait=await window.probe('wait');
  assert.ok(wait.paused && wait.fits);
  assert.deepEqual(wait.states.slice(0,2).sort(),['等待回答','等待授权'].sort());
  for(let i=0;i<4;i++)await window.probe('rest'+i,'less');
  await window.probe('resume','pause');
  const narrow=await window.probe('narrow');
  assert.ok(narrow.fits && !narrow.paused && narrow.count===1);
  await window.stop();
  await window.done;
});

test('unexpected WPF failure releases the active hub',native,async t=>{
  const hub=await listen({keys:newKeys(),port:0});
  const window=openDesktop({hub,output:join(evidence(t),'missing-directory')});
  await Promise.all([assert.rejects(window.done),assert.rejects(window.probe('error'))]);
  await released(hub.port);
});
