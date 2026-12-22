import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempDisposableSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDesktop} from './desktop.mjs';
import {readPosition,writePosition} from './position.mjs';
import {watchMagpie} from './magpie.mjs';
import {createBubble,createTaskDismissals,soloDemo} from './solo.mjs';


test('request success and task completion stay separate in the bubble summary',()=>{
  const view=createBubble()([
    {app:'pi',sessionId:'request',state:'httpOk'},
    {app:'codex',sessionId:'task',state:'completed'}
  ]);
  assert.equal(view.summary,'2 个客户端 · 1 已完成 · 1 请求成功');
});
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
  assert.deepEqual(result.lines.map(r=>r.app),['codex','claude','claude','dsh','pi']);
  assert.deepEqual(result.lines.map(r=>r.state),['httpError','limited','interrupted','httpOk','httpOk']);
  assert.equal(result.lines[0].title,'订单服务');
  assert.equal(result.lines[2].title,'文档中心');
  assert.match(result.lines[1].title,/^会话 \d+$/);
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
  assert.equal(scope.lines[0].state,'httpError');
  assert.doesNotMatch(hub.summary(),/PRIVATE|失败/);
});

test('a busy client cannot crowd out other clients, extra rows stay accessible, shortening resets page',()=>{
  const bubble=createBubble();
  const extra=Array.from({length:6},(_,i)=>({app:'pi',sessionId:'private-'+i,project:'任务'+i,state:'running'}));
  const all=[...extra,...soloDemo().start];
  const first=bubble(all);
  assert.equal(first.pages,2);
  assert.equal(first.lines[0].app,'codex');
  const second=bubble(all,1);
  assert.equal(second.lines.length,5);
  assert.equal(new Set([...first.lines,...second.lines].map(row=>row.title)).size,10);
  assert.equal(bubble([],1).page,0);
  assert.deepEqual(bubble([]).lines,[]);
});

test('the cat reflects urgent tasks across all pages, then clears the old warning',()=>{
  const bubble=createBubble();
  const rows=Array.from({length:7},(_,i)=>({app:'pi',sessionId:'aggregate-'+i,project:'项目'+i,state:'running'}));
  rows[6].state='question';
  assert.equal(bubble(rows,1).state,'question');
  rows[6].state='approval';
  assert.equal(bubble(rows).state,'approval');
  rows[6].state='failed';
  assert.equal(bubble(rows).state,'failed');
  rows[6].state='completed';
  assert.equal(bubble(rows).state,'running');
  rows.forEach(row=>row.state='completed');
  assert.equal(bubble(rows).state,'completed');
  assert.equal(bubble([]).state,'idle');
});

test('a dismissed task stays hidden across refresh and returns only on a new turn',()=>{
  const dismissals=createTaskDismissals();
  const first={app:'pi',sessionId:'session-a',turnId:'turn-1',state:'completed'};
  const other={app:'dsh',sessionId:'session-a',turnId:'turn-1',state:'running'};
  assert.equal(dismissals.dismiss(first,[first,other]),true);
  assert.deepEqual(dismissals.filter([first,other]),[other]);
  assert.deepEqual(dismissals.filter([{...first,state:'running'},other]),[other],
    'a periodic refresh must not restore the dismissed task');
  const nextTurn={...first,turnId:'turn-2',state:'running'};
  assert.deepEqual(dismissals.filter([nextTurn,other]),[nextTurn,other],
    'a new turn in the same session is a new visible task');
  assert.equal(dismissals.dismiss({...first,turnId:'stale'},[nextTurn]),false,
    'a stale remove action must not hide the current turn');
});

test('demo dismissals end with the turn and Magpie dismissals end with the request',()=>{
  const dismissals=createTaskDismissals(),frames=soloDemo();
  assert.ok(dismissals.dismiss(frames.start[0],frames.start));
  assert.deepEqual(dismissals.filter(frames.green),frames.green.slice(1));
  assert.deepEqual(dismissals.filter(frames.next),frames.next);
  const request={app:'pi',sessionId:'session-a',recentAt:10,state:'httpOk'};
  assert.ok(dismissals.dismiss(request,[request]));
  assert.deepEqual(dismissals.filter([]),[]);
  assert.deepEqual(dismissals.filter([{...request}]),[]);
  const later={...request,recentAt:11};
  assert.deepEqual(dismissals.filter([later]),[later]);
});

test('WPF row removal clears only the selected warning across refresh and pagination',{
  skip:process.platform!=='win32',timeout:35000
},async t=>{
  const temp=mkdtempDisposableSync(join(tmpdir(),'solo-dismiss-'));
  t.after(()=>temp.remove());
  const first={app:'pi',sessionId:'private-a',turnId:'first',project:'小店',state:'completed'};
  const second={...first,sessionId:'private-b',state:'question'};
  let rows=[first,second];
  const hub={rows:()=>rows,online:()=>['pi'],close:async()=>{}};
  const win=openDesktop({hub,solo:true,character:'mili',output:process.env.PET_TEST_OUTPUT||temp.path});
  t.after(()=>win.stop());
  const before=await win.probe('dismissBefore');
  assert.deepEqual(before.titles,['小店','小店']);
  assert.deepEqual(before.states,['等待回答','已完成']);
  assert.equal(before.cue,'1');
  await win.probe('dismissClick','dismiss1');
  const after=await win.probe('dismissAfter');
  assert.deepEqual(after.states,['已完成']);
  assert.equal(after.cue,'✓');
  assert.equal(after.detail,'1 项');
  assert.equal(rows.length,2);
  rows=[{...second,state:'failed'},first];
  const refreshed=await win.probe('dismissRefresh');
  assert.deepEqual(refreshed.states,['已完成']);
  await win.probe('dismissLast','dismiss1');
  const empty=await win.probe('dismissEmpty');
  assert.deepEqual(empty.titles,[]);
  assert.equal(empty.petState,'idle');
  assert.equal(empty.cue,'');
  rows=[first,{...second,turnId:'next',state:'running'}];
  assert.deepEqual((await win.probe('dismissNext')).states,['进行中']);
  rows.push(...Array.from({length:5},(_,i)=>({...first,sessionId:`extra-${i}`,recentAt:10-i})));
  await win.probe('dismissForward','forward');
  const lastPage=await win.probe('dismissPageTwo');
  assert.equal(lastPage.page,1);
  assert.deepEqual(lastPage.states,['已完成']);
  await win.probe('dismissPageLast','dismiss1');
  const back=await win.probe('dismissBack');
  assert.equal(back.page,0);
  assert.equal(back.pages,1);
  assert.equal(back.detail,'5 项');
  assert.equal(back.petState,'running');
});

test('one WPF cat and a shared speech bubble show all three clients with accurate lights',{
  skip:process.platform!=='win32',timeout:35000
},async t=>{
  const temp=mkdtempDisposableSync(join(tmpdir(),'solo-cat-'));
  t.after(()=>temp.remove());
  const frames=soloDemo();
  const win=openDesktop({frames,solo:true,character:'both',stepMs:60000,output:process.env.PET_TEST_OUTPUT||temp.path});
  t.after(()=>win.stop());
  const shot=await win.probe('solo');
  assert.equal(shot.count,1);
  assert.equal(shot.bubbles,1);
  assert.ok(shot.width<=492,`pet window including the double-pet stage must stay within 492 DIP, got ${shot.width} DIP`);
  assert.ok(shot.width>=464,'the double-pet stage must retain its minimum width');
  assert.ok(shot.fits&&shot.demo&&shot.noActivate&&shot.topmost);
  assert.equal(shot.bubbleHeight,4*31+14+25);
  assert.ok(!shot.lessVisible&&!shot.moreVisible);
  assert.deepEqual(shot.apps,['Codex','Claude','Cursor','PI']);
  assert.deepEqual(shot.states,['出错','进行中','进行中','已完成']);
  assert.deepEqual(shot.lights,['#FFD64853','#FFF28A26','#FFF28A26','#FF169865']);
  assert.equal(shot.titles.length,4);
  assert.equal(shot.character,'both');
  assert.equal(shot.characterName,'米粒和西瓜');
  assert.equal(shot.mode2d,true);
  assert.equal(shot.petCount,2);
  const puppy=await win.probe('soloXigua','characterXigua');
  assert.equal(puppy.character,'xigua');
  assert.equal(puppy.characterName,'西瓜');
  assert.equal(puppy.petCount,1);
  assert.equal(win.character(),'xigua');
  const both=await win.probe('soloBoth','characterBoth');
  assert.equal(both.character,'both');
  assert.equal(both.petCount,2);
  await win.probe('soloMili','characterMili');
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

test('single-cat window width follows the longest visible project name and stays on screen',{
  skip:process.platform!=='win32',timeout:35000
},async t=>{
  const temp=mkdtempDisposableSync(join(tmpdir(),'solo-project-width-'));
  t.after(()=>temp.remove());
  let rows=[{app:'pi',sessionId:'id-short',project:'小店',state:'running'}];
  const hub={rows:()=>rows,online:()=>['pi'],close:async()=>{}};
  const win=openDesktop({hub,solo:true,character:'mili',output:process.env.PET_TEST_OUTPUT||temp.path});
  t.after(()=>win.stop());
  const short=await win.probe('shortProject');
  rows=[{app:'pi',sessionId:'id-long',project:'大型项目名称'.repeat(12),state:'running'}];
  const long=await win.probe('longProject');
  assert.ok(short.width<360,`a short project name should use a compact window, got ${short.width} DIP`);
  assert.ok(long.width>short.width,`a longer project name should widen the window (${short.width} -> ${long.width} DIP)`);
  assert.ok(long.width<=492,`a long project name should respect the 492 DIP window cap, got ${long.width} DIP`);
  assert.ok(long.bubbleWidth<=460,`the bubble must stay within 460 DIP, got ${long.bubbleWidth} DIP`);
  assert.ok(long.bubbleWidth>short.bubbleWidth);
  assert.ok(long.fits);
  assert.ok(long.left>=long.workAreaLeft);
  assert.ok(long.left+long.width<=long.workAreaRight);
  assert.ok(long.bottom<=long.workAreaBottom&&long.bottom-long.height>=long.workAreaTop);
  assert.ok(long.tip.includes('大型项目名称'.repeat(12)),'the full long title remains available in the tooltip');
  assert.ok(long.tooltips?.some(text=>text.includes('大型项目名称'.repeat(12))),
    'the actual WPF card tooltip must retain the full long title');
  rows=[{app:'pi',sessionId:'id-short',project:'小店',state:'running',recentAt:2},...rows];
  const mixed=await win.probe('mixedProjects');
  assert.equal(mixed.width,long.width,'the longest row must determine width even when it is not first');
  rows=[{app:'pi',sessionId:'id-ascii',project:'iiiiiiiiiiiiiiiiiiii',state:'running'}];
  const narrowLetters=await win.probe('narrowLetters');
  rows=[{app:'pi',sessionId:'id-wide',project:'WWWWWWWWWWWWWWWWWWWW',state:'running'}];
  const wideLetters=await win.probe('wideLetters');
  assert.ok(wideLetters.width>narrowLetters.width,'width must follow rendered glyphs, not character count');
  rows=[{app:'pi',sessionId:'id-short',project:'小店',state:'running'}];
  const again=await win.probe('shortAgain');
  assert.equal(again.width,short.width,'returning to a short project must shrink the window');
  await win.stop();
});

test('single cat collapses without stopping collection and its menu restores the list',{
  skip:process.platform!=='win32',timeout:35000
},async t=>{
  const temp=mkdtempDisposableSync(join(tmpdir(),'solo-collapse-'));
  t.after(()=>temp.remove());
  let rows=[{app:'pi',sessionId:'fold-1',project:'小店',state:'running'}];
  const hub={rows:()=>rows,online:()=>['pi'],close:async()=>{}};
  const win=openDesktop({hub,solo:true,character:'mili',output:process.env.PET_TEST_OUTPUT||temp.path});
  t.after(()=>win.stop());
  const expanded=await win.probe('expanded');
  assert.ok(expanded.width<250,'short names should not leave a full-width control bar');
  const folded=await win.probe('folded','toggleList');
  assert.equal(folded.collapsed,true);
  assert.equal(folded.bubbles,0);
  assert.ok(folded.width<=244&&folded.height<expanded.height);
  rows=[{...rows[0],state:'approval'}];
  const waiting=await win.probe('foldedWait');
  assert.equal(waiting.petState,'approval');
  assert.equal(waiting.cue,'1');
  assert.deepEqual(waiting.online,['pi']);
  const menu=await win.probe('menuOpen','openMenu');
  assert.equal(menu.menuOpen,true);
  assert.equal(menu.menuStyled,true);
  assert.equal(menu.menuHasShadow,true);
  assert.equal(menu.menuFont,'Microsoft YaHei UI');
  assert.ok(menu.menuItems.includes('展开任务列表')&&menu.menuItems.includes('退出桌宠'));
  assert.ok(menu.menuItems.includes('角色：双宠同框（米粒+西瓜）'));
  assert.ok(menu.menuItems.includes('角色：西瓜（2D 小狗）'));
  assert.ok(menu.menuItems.includes('角色：米粒（2D 白猫）'));
  await win.probe('menuToggle','menuToggleList');
  const restored=await win.probe('restored');
  assert.equal(restored.collapsed,false);
  assert.equal(restored.menuOpen,false);
  assert.deepEqual(restored.states,['等待授权']);
  assert.ok(restored.fits&&restored.noActivate);
  await win.stop();
});

test('native window restores a saved position and reset-position persists across restart',{
  skip:process.platform!=='win32',timeout:35000
},async t=>{
  const temp=mkdtempDisposableSync(join(tmpdir(),'solo-placement-'));
  t.after(()=>temp.remove());
  const file=join(temp.path,'position.json');
  assert.ok(writePosition(file,{anchorX:500,bottom:400}));
  let rows=[];
  const hub={rows:()=>rows,online:()=>[],close:async()=>{}};
  const win=openDesktop({hub,solo:true,character:'mili',output:temp.path,positionFile:file});
  t.after(()=>win.stop());
  const restored=await win.probe('positionRestored');
  assert.equal(restored.left,Math.max(restored.workAreaLeft,Math.min(500-restored.width/2,restored.workAreaRight-restored.width)));
  assert.equal(restored.bottom,Math.max(restored.workAreaTop+restored.height,Math.min(400,restored.workAreaBottom)));
  rows=[{app:'pi',sessionId:'placement',project:'大型项目名称'.repeat(12),state:'running'}];
  const resized=await win.probe('positionResized');
  assert.ok(resized.width>restored.width);
  assert.equal(resized.left+resized.width/2,500,'resizing should preserve the cat anchor');
  assert.equal(resized.bottom,400,'resizing should preserve the bottom edge');
  const reset=await win.probe('positionReset','resetPosition');
  assert.deepEqual(readPosition(file),{anchorX:reset.left+reset.width/2,bottom:reset.bottom});
  await win.stop();
  const next=openDesktop({hub,solo:true,character:'mili',output:temp.path,positionFile:file});
  t.after(()=>next.stop());
  const reopened=await next.probe('positionReopened');
  assert.equal(reopened.left,reset.left);
  assert.equal(reopened.bottom,reset.bottom);
  await next.stop();
});

test('single cat keeps all rows reachable, clips only long titles and handles missing data',{
  skip:process.platform!=='win32',timeout:35000
},async t=>{
  const temp=mkdtempDisposableSync(join(tmpdir(),'solo-pages-'));
  t.after(()=>temp.remove());
  let rows=Array.from({length:7},(_,i)=>({app:'pi',sessionId:`id-${i}`,recentAt:7-i,
    project:i<5?'项目'+i+'一二三四五六七八九十'.repeat(4):'小店'+i,state:'running'}));
  const hub={rows:()=>rows,online:()=>['pi'],close:async()=>{}};
  const win=openDesktop({hub,solo:true,character:'mili',output:process.env.PET_TEST_OUTPUT||temp.path});
  t.after(()=>win.stop());
  const full=await win.probe('soloFull');
  assert.equal(full.titles.length,5);
  assert.ok(full.width<=492,`five-row window should stay within 492 DIP, got ${full.width} DIP`);
  assert.ok(full.bubbleWidth<=460,`five-row bubble must stay within 460 DIP, got ${full.bubbleWidth} DIP`);
  assert.equal(full.bubbleHeight,5*31+14+25);
  assert.ok(full.lessVisible&&full.moreVisible);
  assert.ok(full.fits&&full.pages===2);
  await win.probe('soloPage','forward');
  const page=await win.probe('soloPageTwo');
  assert.ok(page.fits&&page.page===1&&page.titles.length===2);
  assert.ok(page.width<full.width,'paging to short names must shrink the window');
  rows=[];
  const empty=await win.probe('soloEmpty');
  assert.ok(empty.fits&&empty.page===0&&empty.count===1&&!empty.titles.length);
  await win.stop();
});

test('short names leave room for the count and controls with hundreds of sessions',{
  skip:process.platform!=='win32',timeout:35000
},async t=>{
  const temp=mkdtempDisposableSync(join(tmpdir(),'solo-many-'));
  t.after(()=>temp.remove());
  const rows=['pi','dsh'].flatMap(app=>Array.from({length:256},(_,i)=>({
    app,sessionId:`row-${i}`,project:'店',state:'running'
  })));
  const hub={rows:()=>rows,online:()=>['pi','dsh'],close:async()=>{}};
  const win=openDesktop({hub,solo:true,character:'mili',output:process.env.PET_TEST_OUTPUT||temp.path});
  t.after(()=>win.stop());
  for(let i=0;i<10;i++)await win.probe('manyStep','forward');
  const page=await win.probe('manySessions');
  assert.equal(page.page,10);
  assert.equal(page.pages,103);
  assert.ok(page.fits,`${JSON.stringify(page)} indicates footer overflow`);
  assert.ok(page.width<250);
});

test('legacy request results retain their own aggregate states',()=>{
  const bubble=createBubble();
  for(const state of ['httpError','limited','interrupted','noResult','httpOk']){
    assert.equal(bubble([{app:'pi',sessionId:'one',state}]).state,state);
  }
});

test('the WPF bubble separates loading, read failure and no records, and colors request results',{
  skip:process.platform!=='win32',timeout:35000
},async t=>{
  const temp=mkdtempDisposableSync(join(tmpdir(),'solo-status-'));
  t.after(()=>temp.remove());
  let rows=[],summary='读取中…';
  const hub={rows:()=>rows,online:()=>[],summary:()=>summary,close:async()=>{}};
  const win=openDesktop({hub,solo:true,character:'mili',output:process.env.PET_TEST_OUTPUT||temp.path});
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
  assert.equal(states.petState,'httpError');
  assert.equal(states.cue,'1');
  assert.deepEqual(states.states,['请求失败','请求限流','请求中断','结果未知','请求成功']);
  assert.deepEqual(states.lights,['#FFD64853','#FFF28A26','#FFF28A26','#FF88949B','#FF169865']);
  rows=[{app:'pi',sessionId:'single-http-ok',project:'一次请求',state:'httpOk'}];
  const requestSuccess=await win.probe('soloHttpOk');
  assert.equal(requestSuccess.states[0],'请求成功');
  assert.equal(requestSuccess.cue,'','an HTTP success must not look like a completed task');
  assert.equal(requestSuccess.petState,'httpOk');
  await win.stop();
});

test('bubble title can show project name or session name',()=>{
  const bubble=createBubble();
  const rows=[{app:'codex',state:'running',project:'magpie-pet',title:'优化气泡',sessionId:'s1',recentAt:1}];
  assert.equal(bubble(rows,0,undefined,'project').lines[0].title,'magpie-pet');
  assert.equal(bubble(rows,0,undefined,'session').lines[0].title,'优化气泡');
  assert.equal(bubble(rows).lines[0].title,'优化气泡');
});
