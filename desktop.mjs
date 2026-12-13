import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createBoard} from './pets.mjs';

const sequence=['start','wait','green','next','terminal','unloaded'];
const script=fileURLToPath(new URL('./native/start.ps1',import.meta.url));

// The window owns no listener or pairing data. Only display fields cross stdin.
export function openDesktop({hub,frames,output,stepMs=4200}){
  if(Boolean(hub)===Boolean(frames))throw Error('需要一个实时或演示数据源');
  const board=createBoard(),demo=Boolean(frames),pending=new Map();
  const args=['-NoProfile','-NonInteractive','-STA','-File',script];
  if(output)args.push('-Evidence',output);
  const shell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const child=spawn(shell,args,{windowsHide:true,stdio:['pipe','pipe','pipe']});
  let count=5,index=0,paused=false,last,interval,force,closing=false,ready=false,failure,diagnostic='';
  const started=setTimeout(()=>fail(Error('桌宠窗口启动超时')),20000);
  const lines=createInterface({input:child.stdout});
  child.stderr.setEncoding('utf8').on('data',text=>{diagnostic=(diagnostic+text).slice(-3000)});
  child.on('error',fail);
  child.stdin.on('error',error=>{if(!['EPIPE','EOF','ECONNRESET'].includes(error.code))fail(error)});

  function draw(probe,action){
    if(closing||child.stdin.destroyed)return;
    const scene=sequence[index];
    const rows=demo?frames[scene]:hub.rows();
    const online=demo?(scene==='unloaded'?[]:['pi','dsh']):hub.online();
    const data={...board(rows,count),online,demo,paused,step:index+1,total:sequence.length};
    const text=JSON.stringify(data);
    if(!probe&&(last===text||child.stdin.writableNeedDrain))return;
    child.stdin.write((probe?JSON.stringify({...data,probe,action}):text)+'\n');
    last=text;
  }
  function advance(){index=(index+1)%sequence.length;draw()}
  function refresh(){
    clearInterval(interval);
    if(!demo)interval=setInterval(()=>draw(),350);
    else if(!paused)interval=setInterval(advance,stepMs);
  }
  lines.on('line',line=>{
    if(closing)return;
    let message;
    try{message=JSON.parse(line)}catch{return fail(Error('桌宠进程响应格式错误'))}
    if(message.probe){
      pending.get(message.probe)?.resolve(message);
      pending.delete(message.probe);
      return;
    }
    switch(message.action){
      case 'ready': ready=true;clearTimeout(started);refresh();break;
      case 'less': count=Math.max(1,count-1);break;
      case 'more': count=Math.min(5,count+1);break;
      case 'pause': if(demo){paused=!paused;refresh()}break;
      case 'next': if(demo){advance();refresh()}break;
      default: return;
    }
    draw();
  });
  function finish(){
    if(closing)return;
    closing=true;
    clearTimeout(started);
    clearInterval(interval);
    child.stdin.end();
    force=setTimeout(()=>child.kill(),4000);
  }
  function fail(error){failure??=error;finish()}
  const done=new Promise((resolve,reject)=>{
    child.once('close',async code=>{
      const stopped=closing;
      closing=true;
      clearTimeout(force);clearTimeout(started);clearInterval(interval);
      lines.close();
      try{await hub?.close()}catch(error){failure??=error}
      if(!stopped&&(!ready||code!==0))failure??=Error(`桌宠窗口异常退出 (${code}) ${diagnostic}`);
      for(const waiter of pending.values())waiter.reject(failure??Error('窗口已关闭'));
      pending.clear();
      if(failure)reject(failure);else resolve();
    });
  });
  function probe(name,action){
    if(!output||closing||pending.has(name)||!/^\w+$/.test(name))throw Error('无法请求窗口测试');
    const result=new Promise((resolve,reject)=>pending.set(name,{resolve,reject}));
    draw(name,action);
    return result;
  }
  draw();
  return {done,stop(){finish();return done},probe};
}
