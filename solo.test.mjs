import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempDisposableSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDesktop} from './desktop.mjs';
import {watchMagpie} from './magpie.mjs';
import {createBubble,soloDemo} from './solo.mjs';

const now=Date.parse('2026-12-13T12:30:00Z');
const header='time,agent,session,status\n';
const line=(app,id,status,min=28)=>`2026-12-13T12:${min}:00Z,${app},${id},${status}\n`;
const data=header+line('pi-desktop','internal',200)+line('codex','internal',502)
  +line('claude-code','secretId',429)+line('dsh','anonymous',200)+line('claude','long',499,26);
const meta=[{agent:'codex',id:'internal',cwd:'C:\\PRIVATE\\订单服务',title:'PRIVATE prompt',last:'2026-12-13T12:28:00Z'},
  {agent:'pi',id:'internal',cwd:'/home/PRIVATE/小店',last:'2026-12-13T12:28:00Z'},
  {agent:'claude',id:'secretId',cwd:'/home/PRIVATE/密钥=PRIVATE',last:'2026-12-13T12:28:00Z'},
  {agent:'claude',id:'long',cwd:'/home/PRIVATE/文档中心',last:'2026-12-13T12:26:00Z'}];

test('one bubble joins project basenames by client and session, never exposes ids or prompts',async t=>{
  const hub=watchMagpie({now:()=>now,read:async()=>data,readProjects:async()=>meta});
  t.after(()=>hub.close());
  await hub.refresh();
  const bubble=createBubble();
  const result=bubble(hub.rows());
  assert.deepEqual(result.lines.map(r=>r.app),['pi','codex','claude','dsh','claude']);
  assert.deepEqual(result.lines.map(r=>r.state),['httpOk','httpError','limited','httpOk','interrupted']);
  assert.deepEqual(result.lines.slice(0,2).map(r=>r.title),['小店','订单服务']);
  assert.equal(result.lines.at(-1).title,'文档中心');
  assert.match(result.lines[2].title,/^会话 \d+$/);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE|internal|secretId|anonymous|[a-f0-9]{64}/);
  assert.deepEqual(bubble(hub.rows().slice().reverse()).lines.map(r=>r.title),result.lines.map(r=>r.title));
});

test('project metadata being unavailable does not break HTTP results or fabricate client state',async t=>{
  const hub=watchMagpie({read:async()=>data,now:()=>now,readProjects:async()=>{throw Error('PRIVATE')}});
  t.after(()=>hub.close());
  await hub.refresh();
  const scope=createBubble()(hub.rows());
  assert.equal(scope.lines.length,5);
  assert.ok(scope.lines.every(row=>row.title.startsWith('会话 ')));
  assert.equal(scope.lines[0].state,'httpOk');
  assert.doesNotMatch(hub.summary(),/PRIVATE|失败/);
});

test('a busy client cannot crowd out other clients, extra rows stay accessible, shortening resets page',()=>{
  const bubble=createBubble();
  const extra=Array.from({length:6},(_,i)=>({app:'pi',sessionId:'private-'+i,project:'任务'+i,state:'running'}));
  const all=[...extra,...soloDemo().start];
  const first=bubble(all);
  assert.equal(first.pages,2);
  assert.deepEqual(first.lines.slice(0,3).map(r=>r.app),['pi','codex','claude']);
  const second=bubble(all,1);
  assert.equal(second.lines.length,4);
  assert.equal(new Set([...first.lines,...second.lines].map(row=>row.title)).size,9);
  assert.equal(bubble([],1).page,0);
  assert.deepEqual(bubble([]).lines,[]);
});

test('one WPF cat and a shared speech bubble show all three clients with accurate lights',{
  skip:process.platform!=='win32',timeout:35000
},async t=>{
  const temp=mkdtempDisposableSync(join(tmpdir(),'solo-cat-'));
  t.after(()=>temp.remove());
  const frames=soloDemo();
  const win=openDesktop({frames,solo:true,stepMs:60000,output:process.env.PET_TEST_OUTPUT||temp.path});
  t.after(()=>win.stop());
  const shot=await win.probe('solo');
  assert.equal(shot.count,1);
  assert.equal(shot.bubbles,1);
  assert.ok(shot.width<=460,`single-cat window should stay compact, got ${shot.width} DIP`);
  assert.ok(shot.fits&&shot.demo&&shot.noActivate&&shot.topmost);
  assert.equal(shot.bubbleHeight,79);
  assert.ok(!shot.lessVisible&&!shot.moreVisible);
  assert.deepEqual(shot.apps,['PI','Codex','Claude']);
  assert.deepEqual(shot.states,['已完成','出错','进行中']);
  assert.deepEqual(shot.lights,['#FF169865','#FFD64853','#FFF28A26']);
  assert.equal(shot.titles.length,3);
  assert.ok((await win.probe('soloPet','pet')).heart);
  await win.probe('soloNext','next');
  const next=await win.probe('soloWait');
  assert.ok(next.states.includes('等待授权')&&next.fits);
  await win.probe('soloPause','pause');
  const paused=await win.probe('soloPaused');
  assert.ok(paused.paused&&paused.detail==='已暂停');
  await win.probe('soloClose','exit');
  await win.done;
});

test('single cat keeps all rows reachable, clips only long titles and handles missing data',{
  skip:process.platform!=='win32',timeout:35000
},async t=>{
  const temp=mkdtempDisposableSync(join(tmpdir(),'solo-pages-'));
  t.after(()=>temp.remove());
  let rows=Array.from({length:7},(_,i)=>({app:'pi',sessionId:`id-${i}`,project:'项目'+i+'一二三四五六七八九十'.repeat(4),state:'running'}));
  const hub={rows:()=>rows,online:()=>['pi'],close:async()=>{}};
  const win=openDesktop({hub,solo:true,output:process.env.PET_TEST_OUTPUT||temp.path});
  t.after(()=>win.stop());
  const full=await win.probe('soloFull');
  assert.equal(full.titles.length,5);
  assert.ok(full.width<=460,`five-row bubble should stay compact, got ${full.width} DIP`);
  assert.equal(full.bubbleHeight,121);
  assert.ok(full.lessVisible&&full.moreVisible);
  assert.ok(full.fits&&full.pages===2);
  await win.probe('soloPage','forward');
  const page=await win.probe('soloPageTwo');
  assert.ok(page.fits&&page.page===1&&page.titles.length===2);
  rows=[];
  const empty=await win.probe('soloEmpty');
  assert.ok(empty.fits&&empty.page===0&&empty.count===1&&!empty.titles.length);
  await win.stop();
});

test('the WPF bubble separates loading, read failure and no records, and colors request results',{
  skip:process.platform!=='win32',timeout:35000
},async t=>{
  const temp=mkdtempDisposableSync(join(tmpdir(),'solo-status-'));
  t.after(()=>temp.remove());
  let rows=[],summary='读取中…';
  const hub={rows:()=>rows,online:()=>[],summary:()=>summary,close:async()=>{}};
  const win=openDesktop({hub,solo:true,output:process.env.PET_TEST_OUTPUT||temp.path});
  t.after(()=>win.stop());
  assert.equal((await win.probe('soloReading')).emptyMessage,'正在读取喜鹊…');
  summary='读取失败 · 自动重试';
  const failure=await win.probe('soloReadFailure');
  assert.equal(failure.emptyMessage,'读取失败 · 自动重试');
  summary='近 30 分钟无记录';
  const empty=await win.probe('soloNoRecords');
  assert.equal(empty.emptyMessage,'暂无任务记录');
  rows=[
    {app:'pi',sessionId:'id-0',project:'one',state:'httpOk'},
    {app:'codex',sessionId:'id-1',project:'two',state:'httpError'},
    {app:'claude',sessionId:'id-2',project:'three',state:'limited'},
    {app:'dsh',sessionId:'id-3',project:'four',state:'interrupted'},
    {app:'opencode',sessionId:'id-4',project:'five',state:'noResult'}
  ];
  summary='近 30 分钟 · 21:00:00 更新';
  const states=await win.probe('soloHttpLights');
  assert.deepEqual(states.states,['请求成功','请求失败','请求限流','请求中断','结果未知']);
  assert.deepEqual(states.lights,['#FF169865','#FFD64853','#FFF28A26','#FFF28A26','#FF88949B']);
  await win.stop();
});
