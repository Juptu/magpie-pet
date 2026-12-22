import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempDisposableSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createBoard} from './pets.mjs';
import {openDesktop} from './desktop.mjs';
import {parseUsage,watchMagpie} from './magpie.mjs';

const now=Date.parse('2026-12-13T12:30:00Z');
const header='\uFEFFtime,agent,error_message,session,status,provider_account\r\n';
const line=(minute,agent,id,code)=>`2026-12-13T12:${minute}:00Z,${agent},"PRIVATE,\r\n""detail""",${id},${code},PRIVATE_ACCOUNT\r\n`;
const sample=header+line('28','dsh','PRIVATE_ID',200)+line('29','pi-desktop','PRIVATE_ID',429)
  +line('27','dsh','PRIVATE_ID',502)+line('26','dsh','PRIVATE_2',499)
  +line('24','other','PRIVATE_X',200)+line('23','dsh','',200);

test('local Magpie separates hosts, handles multiline CSV, and keeps only the latest HTTP result',()=>{
  const rows=parseUsage(sample,now);
  assert.deepEqual(rows.map(r=>[r.app,r.state]),[['pi','limited'],['dsh','httpOk'],['dsh','interrupted'],['other','httpOk']]);
  const view=createBoard()(rows);
  assert.match(view.slots[1].title,/HTTP 200/);
  assert.match(view.slots[1].project,/2 次/);
  assert.doesNotMatch(JSON.stringify(view),/PRIVATE|detail/);
  assert.deepEqual(parseUsage(header,now),[]);
  assert.deepEqual(parseUsage(sample,now+31*60000),[]);
  assert.throws(()=>parseUsage('time,session,status\n',now));
  assert.throws(()=>parseUsage(header+'"unfinished',now));
});

test('the newest sessions replace older ones, even if older sessions had HTTP errors',()=>{
  const board=createBoard();
  const rows=header+Array.from({length:6},(_,i)=>line(String(10+i),'dsh','id'+i,i===0?503:200)).join('');
  assert.equal(board(parseUsage(rows,now)).more,1);
  const next=board(parseUsage(rows+line('29','dsh','new',429),now));
  assert.equal(next.slots.filter(s=>s.state==='limited').length,1);
  assert.ok(!next.slots.some(s=>s.title.includes('503')));
});

test('a failed read clears results, a retry recovers, and close cancels pending reads',async t=>{
  const replies=[sample,Error('PRIVATE'),header];
  const source=watchMagpie({now:()=>now,readProjects:async()=>[],read:async signal=>{
    const value=replies.shift();
    if(value instanceof Error)throw value;
    if(value)return value;
    return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));
  }});
  t.after(()=>source.close());
  await source.refresh();
  assert.equal(source.rows().length,4);
  await source.refresh();
  assert.equal(source.rows().length,0);
  assert.match(source.summary(),/失败/);
  assert.doesNotMatch(source.summary(),/PRIVATE/);
  await source.refresh();
  assert.match(source.summary(),/无记录/);
  const pending=source.refresh();
  assert.equal(source.refresh(),pending);
  await source.close();
  await pending;
});

test('WPF labels Magpie results separately from task completion and shows read failures',{
  skip:process.platform!=='win32',timeout:30000
},async t=>{
  const folder=mkdtempDisposableSync(join(tmpdir(),'magpie-local-'));
  t.after(()=>folder.remove());
  let input=sample;
  const hub=watchMagpie({now:()=>now,readProjects:async()=>[],read:async()=>input,intervalMs:60000});
  await hub.refresh();
  const win=openDesktop({hub,output:process.env.PET_TEST_OUTPUT||folder.path});
  t.after(()=>win.stop());
  const first=await win.probe('local');
  assert.equal(first.mode,'本地喜鹊');
  assert.deepEqual(first.states,['请求限流','请求成功','请求中断','请求成功','陪伴中']);
  assert.match(first.tip,/HTTP 429/);
  assert.doesNotMatch(JSON.stringify(first),/PRIVATE/);
  input=sample+line('30','pi-desktop','PRIVATE_ID',200);
  await hub.refresh();
  assert.equal((await win.probe('recovery')).states[0],'请求成功');
  for(let i=0;i<4;i++)await win.probe('localLess'+i,'less');
  const narrow=await win.probe('localNarrow');
  assert.ok(narrow.fits&&narrow.more===3,JSON.stringify(narrow));
  input='broken';
  await hub.refresh();
  const failed=await win.probe('localError');
  assert.match(failed.detail,/失败/);
  assert.ok(failed.fits && failed.states[0]==='陪伴中');
  await win.probe('localExit','exit');
  await win.done;
});
