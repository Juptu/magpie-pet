import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {join} from 'node:path';
import {mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {spriteBuffer,frames as stateFrames} from './sprites.mjs';
import {icons} from './icons.mjs';
import {fileURLToPath} from 'node:url';
import {createBoard} from './pets.mjs';
import {createBubble,createTaskDismissals} from './solo.mjs';
import {readPosition,writePosition} from './position.mjs';
import {isCharacter,normalizeCharacter} from './characters.mjs';

const sequence=['start','wait','green','next','terminal','unloaded'];
const script=fileURLToPath(new URL('./native/start.ps1',import.meta.url));

// The window owns no listener or pairing data. Only display fields cross stdin.
export function openDesktop({hub,frames,output,stepMs=4200,solo=false,character,onCharacter,titleMode='session',
  positionFile=(output||frames||!process.env.LOCALAPPDATA)?undefined:join(process.env.LOCALAPPDATA,'DesktopTaskPet','position.json')}){
  if(Boolean(hub)===Boolean(frames))throw Error('需要一个实时或演示数据源');
  const board=createBoard(),bubble=createBubble(),dismissals=createTaskDismissals();
  const demo=Boolean(frames),pending=new Map();
  let dismissTargets=new Map(),nextId=0;
  const placement=positionFile?readPosition(positionFile):undefined;
  const args=['-NoProfile','-NonInteractive','-STA','-File',script];
  if(output)args.push('-Evidence',output);
  const shell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const spriteDir=join(process.env.LOCALAPPDATA||tmpdir(),'DesktopTaskPet','sprites');
  mkdirSync(spriteDir,{recursive:true});
  for(const name of ['mili','xigua']){
    writeFileSync(join(spriteDir,name+'.png'),spriteBuffer(name));
    for(const [state,data] of Object.entries(stateFrames[name]))
      writeFileSync(join(spriteDir,name+'-'+state+'.png'),Buffer.from(data,'base64'));
  }
  mkdirSync(join(spriteDir,'icons'),{recursive:true});
  for(const [name,data] of Object.entries(icons))
    writeFileSync(join(spriteDir,'icons',name+'.png'),Buffer.from(data,'base64'));
  const child=spawn(shell,args,{windowsHide:true,stdio:['pipe','pipe','pipe'],
    env:{...process.env,MAGPIE_PET_SPRITES:spriteDir}});
  let count=solo?1:5,index=0,page=0,paused=false,last,interval,force,closing=false,windowReady=false,failure,diagnostic='';
  let currentCharacter=normalizeCharacter(character);
  let currentTitleMode=titleMode==='project'?'project':'session';
  const started=setTimeout(()=>fail(Error('桌宠窗口启动超时')),20000);
  let resolveReady,rejectReady,readyClosed=false;
  const ready=new Promise((resolve,reject)=>{resolveReady=resolve;rejectReady=reject});
  // A standalone caller may only await done. The controller still awaits ready.
  ready.catch(()=>{});
  function readyFailed(reason){if(!readyClosed){readyClosed=true;rejectReady(reason)}}
  const lines=createInterface({input:child.stdout});
  child.stderr.setEncoding('utf8').on('data',text=>{diagnostic=(diagnostic+text).slice(-3000)});
  child.on('error',fail);
  child.stdin.on('error',error=>{if(!['EPIPE','EOF','ECONNRESET'].includes(error.code))fail(error)});

  function draw(probe,action){
    if(closing||child.stdin.destroyed)return;
    const scene=sequence[index];
    const sourceRows=demo?frames[scene]:hub.rows();
    const rows=solo?dismissals.filter(sourceRows):sourceRows;
    const online=demo?(scene==='unloaded'?[]:['pi','dsh']):hub.online?.()??[];
    let view=solo?null:board(rows,count);
    const targets=new Map();
    if(solo){
      // Only opaque handles for the visible page cross the pipe. Never reuse one for a new turn.
      view=bubble(rows,page,({app,sessionId,turnId,recentAt})=>{
        if(!sessionId)return;
        const target={app,sessionId,turnId,recentAt};
        const previous=[...dismissTargets].find(([,old])=>dismissals.sameTask(old,target));
        const id=previous?.[0]??String(++nextId);
        targets.set(id,target);
        return id;
      },currentTitleMode);
      page=view.page;
      view={slots:view.lines.length?[{app:view.lines[0].app,state:view.state}]:[null],
        solo:true,soloLines:view.lines,page:view.page,pages:view.pages,more:view.more,totalRows:view.total,
        summary:view.summary,attention:view.attention,waiting:view.waiting,working:view.working};
    }else view={...view,solo:false};
    const data={...view,online,demo,paused,step:index+1,total:sequence.length,placement,character:currentCharacter,
      magpie:hub?.summary?.()};
    const text=JSON.stringify(data);
    if(!probe&&(last===text||child.stdin.writableNeedDrain))return;
    dismissTargets=targets;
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
      case 'ready':
        windowReady=true;clearTimeout(started);refresh();
        if(!readyClosed){readyClosed=true;resolveReady()}
        break;
      case 'position': if(positionFile)writePosition(positionFile,message);return;
      case 'character':
        if(!isCharacter(message.character))return;
        currentCharacter=message.character;
        onCharacter?.(currentCharacter);
        break;
      case 'dismiss':
        if(!solo||!dismissals.dismiss(dismissTargets.get(message.dismissId),demo?frames[sequence[index]]:hub.rows()))return;
        break;
      case 'less': if(solo)page=Math.max(0,page-1);else count=Math.max(1,count-1);break;
      case 'more': if(solo)page++;
        else count=Math.min(5,count+1);break;
      case 'previous': if(solo)page=Math.max(0,page-1);break;
      case 'forward': if(solo)page++;break;
      case 'pause': if(demo){paused=!paused;refresh()}break;
      case 'next': if(demo){advance();refresh()}break;
      default: return;
    }
    draw();
  });
  function finish(){
    if(closing)return;
    closing=true;
    readyFailed(failure??Error('桌宠窗口已关闭'));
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
      if(!stopped&&(!windowReady||code!==0))failure??=Error(`桌宠窗口异常退出 (${code}) ${diagnostic}`);
      readyFailed(failure??Error('桌宠窗口在就绪前退出'));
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
  return {done,ready,stop(){finish();return done},probe,
    character:()=>currentCharacter,
    setCharacter(next){
      if(!isCharacter(next))return false;
      currentCharacter=next;draw();return true;
    },
    titleMode:()=>currentTitleMode,
    setTitleMode(next){
      if(next!=='project'&&next!=='session')return false;
      currentTitleMode=next;draw();return true;
    }};
}
