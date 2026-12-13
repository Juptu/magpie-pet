// Exercise the packaged entry points. Both upstream event producers are simulated.
import {EventEmitter} from 'node:events';
import {mkdtempDisposableSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {build,newKeys,root} from './build.mjs';
import {listen,render} from './hub.mjs';

export async function runDemo({detail=false,show=false}={}) {
  const keys=newKeys();
  const temp=mkdtempDisposableSync(join(root,'.private-demo-'));
  const frames={},calls=[],events=new EventEmitter(),bus=new EventEmitter();
  const saved=globalThis.pi;
  let hub,plugin,dispose,permission=false;
  try {
    hub=await listen({keys,port:0});
    const manifest=build(temp.path,keys,hub.port,detail);
    const id='demo-9271';
    const cwd='C:\\private-parent\\工作台';
    const session={id,header:{id,cwd}};
    const agent={id,session};
    const snapshot={active:true,running:true,queue:[],pendingInput:[],cursor:1};
    const ctx={
      effect(setup){dispose=setup()},
      on(name,handler){bus.on(name,handler);return ()=>bus.off(name,handler)},
      sessionTitle:{get:()=>({title:'测试报告',source:{kind:'user'}})},
      agents:{get:()=>agent},
      sessionController:{list:async()=>({items:[]}),state:async()=>({...snapshot})}
    };
    let turn='one',piRunning=true;
    globalThis.pi={events,session:{getActive:async()=>({sessionId:id,projectPath:cwd,activeTurn:{turnId:turn}})},
      net:{getCapabilities:async()=>({fetchRedirectModes:['error']}),fetch:async req=>{
        if(req.url!==`http://127.0.0.1:${hub.port}/v1/snapshot`||req.redirect!=='error')throw Error('Unexpected transport');
        const r=await fetch(req.url,{method:req.method,body:req.body,headers:req.headers,redirect:req.redirect,signal:AbortSignal.timeout(req.timeoutMs)});
        return {status:r.status,bodyText:await r.text()};
      }},
      desktop:{async invoke({operation}){
        calls.push(operation);
        if(!detail)throw Error('Basic mode must never request desktop control');
        if(operation==='session/list')return {runningSessionIds:piRunning?[id]:[],sessions:[{id,title:'核对订单',projectPath:cwd,source:'desktop'}]};
        if(operation==='agent/getStatus')return {isRunning:piRunning,currentTurnId:turn,pendingToolConfirmations:0};
        if(operation==='agent/pendingInteractive')return {asks:[],permissions:permission?[{text:'FAKE_PRIVATE'}]:[]};
        throw Error('Unexpected desktop operation');
      }}
    };
    const dsh=await import(pathToFileURL(join(temp.path,'dsh','index.js')).href);
    plugin=createRequire(import.meta.url)(join(temp.path,'pi',manifest.main));
    dsh.apply(ctx);await plugin.onLoad();
    function dshTurn(n,kind){
      snapshot.cursor++; snapshot.running=!kind;
      bus.emit('session/event',session,{type:kind?'turn/end':'turn/start',seq:snapshot.cursor,
        data:{turn:n,reason:kind?{kind}:undefined}});
    }
    function piTurn(reason){
      piRunning=!reason;
      events.emit(reason?'session:turnEnded':'session:turnStarted',{sessionId:id,turnId:turn,reason});
    }
    async function capture(key,piState,dshState,label){
      const limit=Date.now()+5500;
      for(;;){
        const rows=hub.rows();
        if(rows.length===2 && rows.find(r=>r.app==='pi')?.state===piState && rows.find(r=>r.app==='dsh')?.state===dshState){
          frames[key]=rows;
          if(show)console.log(`\n${label}\n${render(rows)}`);
          break;
        }
        if(Date.now()>limit)throw Error(`未收到预期状态 ${key} ${JSON.stringify(rows)}`);
        await delay(20);
      }
    }
    dshTurn(1);piTurn();
    await capture('start','running','running','两端同时开始');
    permission=true; snapshot.pendingInput=['question'];
    await capture('wait',detail?'approval':'running','question','出现待处理请求');
    permission=false;snapshot.pendingInput=[];dshTurn(1,'completed');piTurn('completed');
    await capture('green','completed','completed','两端本轮正常结束');
    turn='two';piTurn();dshTurn(2);
    await capture('next','running','running','继续工作，绿灯自动清除');
    events.emit('session:turnEnded',{sessionId:id,turnId:'one',reason:'completed'});
    bus.emit('session/event',session,{type:'turn/end',seq:2,data:{turn:1,reason:{kind:'completed'}}});
    await delay(120);
    await capture('late','running','running','上一轮迟到的消息不会点亮绿灯');
    piTurn('aborted');dshTurn(2,'error');
    await capture('terminal','stopped','failed','停止和失败分别显示');
    await plugin.onUnload();await dispose();dispose=undefined;
    await capture('unloaded','unknown','unknown','断开采集后状态未知');
    return {frames,port:hub.port,calls,grants:manifest.permissions,listeners:bus.eventNames().length+events.eventNames().length};
  } finally {
    try {await Promise.allSettled([plugin?.onUnload(),dispose?.()]);await hub?.close()}
    finally {if(saved===undefined)delete globalThis.pi;else globalThis.pi=saved;temp.remove()}
  }
}
if(import.meta.main){
  console.log('隔离演示 · 模拟两个宿主，实测本机 HTTP 传输 · 没有安装插件');
  await runDemo({detail:!process.argv.includes('--basic'),show:true});
  console.log('\n演示结束，已关闭监听并清理临时测试包。');
}
