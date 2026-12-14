import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {delimiter,isAbsolute,join} from 'node:path';
import {fileURLToPath} from 'node:url';

let child,pending;
export default {
  id:'magpie-desktop-pet',
  async server(input,options={}){
    if(pending)return pending;
    const port=options.port??48737;
    if(!Number.isInteger(port)||port<1||port>65535)throw Error('桌宠插件端口必须在 1–65535 之间');
    const name=process.platform==='win32'?'node.exe':'node';
    const node=(process.env.PATH??'').split(delimiter).map(dir=>dir.replace(/^"|"$/g,''))
      .filter(isAbsolute).map(dir=>join(dir,name)).find(file=>existsSync(file));
    if(!node)throw Error('桌宠插件需要 PATH 中的 Node.js 24.2 或更高版本');
    pending=new Promise((resolve,reject)=>{
      child=spawn(node,[fileURLToPath(new URL('./host.mjs',import.meta.url)),String(port)],{
        windowsHide:true,stdio:['pipe','pipe','pipe']
      });
      const owned=child;
      owned.stdin.on('error',()=>{});
      const timeout=setTimeout(()=>{owned.stdin.end();reject(Error('桌宠插件服务启动超时'))},10000);
      let text='';
      owned.stdout.on('data',chunk=>{
        text=(text+chunk).slice(-1024);
        if(text.includes('\n')){clearTimeout(timeout);resolve({})}
      });
      // CLI errors can carry private exports; do not forward arbitrary child output.
      owned.stderr.resume();
      owned.once('error',()=>{clearTimeout(timeout);pending=undefined;reject(Error('无法启动桌宠插件宿主'))});
      owned.once('close',()=>{clearTimeout(timeout);if(child===owned){child=undefined;pending=undefined}reject(Error('桌宠插件宿主已退出'))});
    });
    return pending;
  }
};
// Magpie exits its Bun host on disable/reload. Ending this pipe lets Node close
// the WPF stdin and stop its polling before it exits, without detached daemons.
process.once('exit',()=>{child?.stdin.destroy()});
