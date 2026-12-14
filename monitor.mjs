import {readFileSync} from 'node:fs';
import {listen,render} from './hub.mjs';
import {openDesktop} from './desktop.mjs';
import {runDemo} from './demo.mjs';
import {watchMagpie} from './magpie.mjs';
import {soloDemo} from './solo.mjs';

function terminal(hub){
  let last;
  function draw(){
    const text=render(hub.rows());
    if(text===last)return;
    last=text;
    if(process.stdout.isTTY)console.clear();
    console.log(`任务状态  ${new Date().toLocaleTimeString('zh-CN')}  ·  Ctrl+C 退出\n${text}`);
  }
  draw();
  const update=setInterval(draw,350);
  return {stop:async()=>{clearInterval(update);await hub.close()}};
}

async function main(){
  const pets=process.argv.includes('--pets'), demo=process.argv.includes('--demo');
  const solo=process.argv.includes('--solo');
  const magpie=process.argv.includes('--magpie');
  if(solo&&!pets)throw Error('单猫浮窗请使用 node monitor.mjs --pets --solo');
  if(magpie&&(!pets||demo))throw Error('本地喜鹊请使用 node monitor.mjs --pets --magpie');
  if(demo&&!pets)throw Error('浮窗演示请使用 node monitor.mjs --pets --demo');
  if(pets&&process.platform!=='win32')throw Error('桌宠浮窗需要 Windows 桌面环境。');
  let hub,frames;
  if(magpie){
    console.log('本地喜鹊 · 显示近 30 分钟内各会话最近一次请求的结果。每次查询结束 15 秒后刷新。');
    hub=watchMagpie();
  }else if(demo){
    if(solo){
      console.log('单猫演示 · 正在模拟 PI、Codex 和 Claude 状态，不读取本机配置。');
      frames=soloDemo();
    }else{
      console.log('五猫演示 · 正在模拟 PI 和 DSH 事件，不读取本机配对配置。');
      ({frames}=await runDemo({detail:true}));
    }
  }else{
    let config;
    try{config=JSON.parse(readFileSync(new URL('./.private/hub.json',import.meta.url),'utf8'))}
    catch{throw Error('无法读取本机配对配置。首次联调请先运行 node build.mjs，体验演示请运行 node monitor.mjs --pets --demo 或 node monitor.mjs --pets --solo --demo。')}
    hub=await listen(config);
    console.log(`本机任务监视器 · 127.0.0.1:${hub.port} · Ctrl+C 退出`);
  }
  let monitor;
  try{monitor=pets?openDesktop({hub,frames,solo}):terminal(hub)}
  catch(error){await hub?.close();throw error}
  const stop=()=>{void monitor.stop().catch(()=>{process.exitCode=1})};
  process.once('SIGINT',stop);
  process.once('SIGTERM',stop);
  if(pets){
    console.log(solo?'轻点摸头，按住拖动，行尾 × 仅移除本轮状态。右键菜单或在终端按 Ctrl+C 退出。':
      '轻点摸头，按住拖动，点 × 或在终端按 Ctrl+C 退出。');
    await monitor.done;
  }
}
try{await main()}catch(error){
  console.error(error.code==='EADDRINUSE'?'汇总端口已占用，请先关闭已有监视器。':error.message);
  process.exitCode=1;
}
