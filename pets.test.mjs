import test from 'node:test';
import assert from 'node:assert/strict';
import {createBoard} from './pets.mjs';
import {listen} from './hub.mjs';
import {newKeys} from './build.mjs';
import bridge from './bridge.cjs';

const task=(id,state='running',app='pi')=>({app,sessionId:id,turnId:'first',state,project:'工作台',title:`任务${id}`});
const titles=frame=>frame.slots.map(s=>s?.title);

test('two hosts with the same ID keep separate seats across new turns and reordering',()=>{
  const board=createBoard();
  assert.deepEqual(board([]).slots,[null,null,null,null,null]);
  const pi=task('a'), dsh=task('a','running','dsh');
  assert.deepEqual(board([pi,dsh]).slots.map(s=>s?.app),['pi','dsh',undefined,undefined,undefined]);
  const wait=board([{...dsh,state:'question'},{...pi,state:'completed'}]);
  assert.deepEqual(wait.slots.slice(0,2).map(s=>s.state),['completed','question']);
  const next=board([{...dsh,state:'unknown'},{...pi,turnId:'second',title:'调试'}]);
  assert.deepEqual(next.slots[0],{app:'pi',state:'running',project:'工作台',title:'调试'});
  assert.equal(next.slots[1].state,'unknown');
  assert.ok(board([]).slots.every(x=>x===null));
});

test('prompts, failures and active work take priority without swapping equal-ranked assignments',()=>{
  const board=createBoard();
  const rows=['completed','stopped','unknown','running','running'].map((s,i)=>task(String(i),s));
  assert.deepEqual(titles(board(rows)),['任务3','任务4','任务0','任务1','任务2']);
  const extra=[task('5','running'),task('6','question'),task('7','approval'),task('8','failed')];
  const after=board([...extra,...rows].reverse());
  assert.deepEqual(titles(after),['任务3','任务4','任务6','任务7','任务8']);
  assert.equal(after.more,4);
  assert.deepEqual(titles(board([...extra,...rows])),titles(after));
  assert.deepEqual(titles(board([task('0','completed'),task('9','retrying')],1)),['任务9']);
});

test('rest and return redistribute tasks immediately while leaving occupied seats alone',()=>{
  const board=createBoard();
  const rows=[task('a'),task('b'),task('c')];
  board(rows);
  rows[2].state='approval';
  assert.deepEqual(titles(board(rows,2)),['任务a','任务c']);
  assert.equal(board(rows,2).more,1);
  assert.deepEqual(titles(board(rows,5)),['任务a','任务c','任务b',undefined,undefined]);
  assert.throws(()=>board(rows,0),RangeError);
  assert.throws(()=>board(rows,6),RangeError);
});

test('the display pipe excludes fallback IDs, paths, obvious secrets and non-display fields',()=>{
  const board=createBoard();
  for(const title of ['example-session','example-','C:\\private\\file','/home/person/app','token=PRIVATE','密钥：PRIVATE','a'.repeat(64)]){
    const row={...task('example-session'),title,body:'PRIVATE BODY',key:'PRIVATE KEY',project:'项目'};
    assert.deepEqual(board([row]).slots[0],{app:'pi',state:'running',project:'项目',title:'会话'});
  }
  const ordinary=board([{...task('example-session'),title:'example',project:'token=PRIVATE'}]).slots[0];
  assert.equal(ordinary.title,'example');
  assert.equal(ordinary.project,'');
});

test('hub to pets: online but empty, minimal labels, timeout, recovery and unload',async t=>{
  let now=Date.now();
  const keys=newKeys(),hub=await listen({keys,port:0,now:()=>now});
  const link=bridge.connect('pi',undefined,{port:hub.port,key:keys.pi,heartbeatMs:60000});
  t.after(async()=>{await link.close();await hub.close()});
  const board=createBoard();
  assert.deepEqual(hub.online(),[]);
  assert.equal(await link.flush(),true);
  assert.deepEqual(hub.online(),['pi']);
  assert.equal(board(hub.rows()).slots[0],null);
  link.set({...task('private-id','completed'),title:'<测试 & 标签>',project:'C:\\secret\\项目'});
  await link.flush();
  const current=()=>board(hub.rows()).slots[0];
  assert.deepEqual(current(),{app:'pi',title:'<测试 & 标签>',project:'项目',state:'completed'});
  link.set({...task('session-id-full','completed'),title:'session-'});
  await link.flush();
  assert.deepEqual(titles(board(hub.rows())).slice(0,2),['<测试 & 标签>','会话']);
  now+=12000;
  assert.deepEqual(hub.online(),[]);
  assert.equal(current().state,'unknown');
  await link.flush();
  assert.equal(current().state,'completed');
  await link.close();
  assert.deepEqual(hub.online(),[]);
  assert.equal(current().state,'unknown');
});
