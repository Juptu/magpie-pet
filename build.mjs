import {randomBytes} from 'node:crypto';
import {copyFileSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

export const root = fileURLToPath(new URL('.', import.meta.url));
const packageVersion=JSON.parse(readFileSync(join(root,'package.json'),'utf8')).version;

export const newKeys=()=>({pi:randomBytes(32).toString('hex'),dsh:randomBytes(32).toString('hex')});
const files={pi:['main.js','adapter.cjs'],dsh:['index.js','adapter.mjs','package.json','icon.svg',
  'cordis.patch.yml','locale/zh.json','locale/en.json']};
export function build(target,keys,port,detail=false){
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('本机端口无效');
  for(const app of ['pi','dsh']){
    const dest=join(target,app);
    mkdirSync(dest,{mode:0o700});
    if(app==='dsh')mkdirSync(join(dest,'locale'));
    for(const file of files[app])copyFileSync(join(root,app,file),join(dest,file));
    copyFileSync(join(root,'bridge.cjs'),join(dest,'bridge.cjs'));
    writeFileSync(join(dest,'pairing.json'),JSON.stringify({key:keys[app],port,detail:app==='pi'&&detail}),{mode:0o600,flag:'wx'});
  }
  const manifest=JSON.parse(readFileSync(join(root,'pi','manifest.json'),'utf8'));
  manifest.version=packageVersion;
  if(detail){
    manifest.permissions.push('desktop.control');
    manifest.description='本机桌宠测试版，查询后台任务、会话标题与等待状态。仅调用查询操作。';
  }
  writeFileSync(join(target,'pi','manifest.json'),JSON.stringify(manifest,null,2));
  return manifest;
}
if(import.meta.main){
  const dest=join(root,'.private');
  const keys=newKeys(),port=48736;
  mkdirSync(dest,{mode:0o700}); // Never overwrite or rotate an existing pair silently.
  build(dest,keys,port,process.argv.includes('--detail'));
  writeFileSync(join(dest,'hub.json'),JSON.stringify({keys,port}),{mode:0o600,flag:'wx'});
  console.log('已在 .private 生成本机专用测试包，含临时配对密钥。请勿分享。没有执行安装。');
}
