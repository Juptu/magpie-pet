import {createServer} from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {mkdir,open,readFile,rename,unlink} from 'node:fs/promises';
import {homedir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openDesktop} from '../desktop.mjs';
import {watchMagpie} from '../magpie.mjs';
import {createMergedSource,validPair} from './source.mjs';
import {isCharacter,normalizeCharacter} from '../characters.mjs';
import {spriteBuffer} from '../sprites.mjs';
import {iconBuffer} from '../icons.mjs';

const assets=new Map([
  ['app.js',[new URL('./ui/app.js',import.meta.url),'text/javascript; charset=utf-8']],
  ['style.css',[new URL('./ui/style.css',import.meta.url),'text/css; charset=utf-8']],
  ['icon.png',[new URL('./ui/icon.png',import.meta.url),'image/png']],
  ['cats.png',[new URL('../native/cats.png',import.meta.url),'image/png']],
]);
const VERSION=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8').catch(()=>'{}')).version||'';
const startupError='无法启动桌宠，请检查 Windows PowerShell、WPF 是否可用后重试。';
const sandboxCsp=(local,uiOrigin)=>{
  const allowed=[local,local.replace('http://127.0.0.1','http://localhost')];
  if(allowed.includes(uiOrigin))allowed.push(uiOrigin);
  const sources=["'self'",...new Set(allowed)].join(' ');
  return `default-src 'none'; script-src ${sources}; style-src ${sources}; img-src ${sources}; connect-src ${sources}; object-src 'none'; base-uri 'none'; form-action 'none'`;
};

async function saveAtomically(file,text){
  await mkdir(dirname(file),{recursive:true});
  const temp=join(dirname(file),`.startup-${randomBytes(8).toString('hex')}.tmp`);
  let handle;
  try{
    handle=await open(temp,'wx',0o600);
    await handle.writeFile(text,'utf8');
    await handle.sync();await handle.close();handle=undefined;
    await rename(temp,file);
  }catch(error){
    await handle?.close().catch(()=>{});
    await unlink(temp).catch(()=>{});
    throw error;
  }
}

export async function createPetService(options={}){
  const {
    port=48737,platform=process.platform,createSource,openWindow=openDesktop,usage=watchMagpie,
    dataDir=process.env.LOCALAPPDATA?join(process.env.LOCALAPPDATA,'DesktopTaskPet'):
      join(homedir(),'.desktop-task-pet')
  }=options;
  const pairFile=options.pairFile??join(dataDir,'magpie-pair.json');
  const bundledPair=fileURLToPath(new URL('./.private/hub.json',import.meta.url));
  const settingsFile=options.settingsFile??join(dataDir,'magpie.json');
  if(!Number.isInteger(port)||port<0||port>65535)throw Error('Invalid plugin port');
  const token=randomBytes(32).toString('hex');
  const sourceFactory=createSource??(()=>createMergedSource({
    pairFile:options.pairFile??[pairFile,bundledPair],usage
  }));
  let window,source,state='stopped',error='',opening,closing,shuttingDown=false,autoTimer,settingsError='';
  const settings={autoStart:false,character:normalizeCharacter(),titleMode:'session'};
  try{
    const saved=JSON.parse(await readFile(settingsFile,'utf8'));
    settings.autoStart=saved?.autoStart===true;
    settings.character=normalizeCharacter(saved?.character);
    settings.titleMode=saved?.titleMode==='project'?'project':'session';
  }catch(readFailure){
    if(readFailure?.code!=='ENOENT')settingsError='启动设置未能读取，已使用默认值（不跟随启动）。';
  }

  function status(){
    const report=source?.report?.();
    return {version:VERSION,state,summary:source?.summary()??'桌宠关闭时暂停读取',count:source?.rows().length??0,error,
      autoStart:settings.autoStart,character:settings.character,titleMode:settings.titleMode,settingsError,...report};
  }
  async function saveSettings(){
    await saveAtomically(settingsFile,JSON.stringify(
      {autoStart:settings.autoStart,character:settings.character,titleMode:settings.titleMode}));
  }
  function failed(message=startupError){error=message;state='error'}
  function observeDone(owned){
    owned.done.then(async()=>{
      if(window!==owned)return;
      window=undefined;state='stopped';error='';
      const old=source;
      try{await old?.close?.()}catch{}
      finally{if(source===old)source=undefined}
    },async()=>{
      if(window!==owned)return;
      window=undefined;failed('桌宠进程意外退出，请重新打开桌宠。');
      const old=source;
      try{await old?.close?.()}catch{}
      finally{if(source===old)source=undefined}
    });
  }
  async function open(){
    if(shuttingDown)throw Error('Service closing');
    if(closing){await closing;return open()}
    if(opening)return opening;
    if(window)return;
    if(platform!=='win32'){failed('原生桌宠需要在 Windows 桌面版喜鹊中运行。');throw Error(error)}
    if(autoTimer){clearImmediate(autoTimer);autoTimer=undefined}
    state='starting';error='';
    opening=(async()=>{
      let owned,created;
      try{
        created=await sourceFactory();source=created;
        if(shuttingDown)throw Error('Service closing');
        owned=openWindow({hub:created,solo:true,character:settings.character,titleMode:settings.titleMode,
          onCharacter:next=>{
            if(!isCharacter(next)||next===settings.character)return;
            settings.character=next;
            saveSettings().then(()=>{settingsError=''},()=>{
              settingsError='无法保存角色选择，请检查本地应用数据目录是否可写后重试。';
            });
          }});window=owned;
        observeDone(owned);
        await owned.ready;
        await created.ready;
        if(window!==owned||shuttingDown)throw Error('Window closed before ready');
        state='running';
      }catch(startFailure){
        if(window===owned)window=undefined;
        const old=source;
        if(source===created)source=undefined;
        await Promise.allSettled([owned?.stop?.(),created?.close?.(),old===created?undefined:old?.close?.()]);
        if(!shuttingDown)failed();
        throw Error(error||'桌宠未能启动');
      }finally{opening=undefined}
    })();
    return opening;
  }
  function stop(){
    if(autoTimer){clearImmediate(autoTimer);autoTimer=undefined}
    if(closing)return closing;
    closing=(async()=>{
      await opening?.catch(()=>{});
      const owned=window,old=source;
      window=undefined;
      await Promise.allSettled([owned?.stop?.(),old?.close?.()]);
      if(source===old)source=undefined;
      if(!window){state='stopped';error=''}
    })().finally(()=>{closing=undefined});
    return closing;
  }
  function authorized(req){
    const supplied=Buffer.from(req.headers.authorization??'');
    const expected=Buffer.from(`Bearer ${token}`);
    return supplied.length===expected.length&&timingSafeEqual(supplied,expected);
  }
  const server=createServer(async(req,res)=>{
    const json=(data,code=200)=>{res.writeHead(code,{'content-type':'application/json; charset=utf-8'});res.end(JSON.stringify(data))};
    res.setHeader('cache-control','no-store');res.setHeader('x-content-type-options','nosniff');
    res.setHeader('referrer-policy','no-referrer');
    const local=`http://127.0.0.1:${server.address().port}`;
    const localhost=local.replace('127.0.0.1','localhost');
    if(![`127.0.0.1:${server.address().port}`,`localhost:${server.address().port}`].includes(req.headers.host))return json({error:'Forbidden host'},403);
    const origin=req.headers.origin;
    if(origin&&origin!=='null'&&origin!==local&&origin!==localhost)return json({error:'Forbidden origin'},403);
    if(origin){
      // Magpie's sandboxed frame is an opaque origin: it may fetch the
      // token-protected loopback API only after its origin is echoed here.
      res.setHeader('access-control-allow-origin',origin);
      res.setHeader('access-control-allow-headers','Authorization, Content-Type');
      res.setHeader('access-control-allow-methods','GET, POST, OPTIONS');
      res.setHeader('vary','Origin');
    }
    let url;try{url=new URL(req.url,local)}catch{return json({error:'Bad URL'},400)}
    try{
      if(req.method==='OPTIONS'){res.writeHead(204);return res.end()}
      if(url.pathname==='/api/ping'&&req.method==='GET')return json({app:'magpie-desktop-pet',protocol:1});
      if(url.pathname.startsWith('/api/')){
        if(!authorized(req))return json({error:'Unauthorized'},401);
        if(url.pathname==='/api/status'&&req.method==='GET')return json(status());
        const characterRoute=url.pathname.match(/^\/api\/character\/([a-z0-9-]+)$/);
        const titleRoute=url.pathname.match(/^\/api\/title\/(project|session)$/);
        if(!characterRoute&&!titleRoute&&!['/api/open','/api/close','/api/autostart/on','/api/autostart/off','/api/pair'].includes(url.pathname))return json({error:'Not found'},404);
        if(req.method!=='POST')return json({error:'Method not allowed'},405);
        if(url.pathname==='/api/pair'){
          if(!req.headers['content-type']?.startsWith('application/json'))return json({error:'Content type must be application/json'},415);
          let bytes=0,body='';req.setEncoding('utf8');
          for await(const chunk of req){
            bytes+=Buffer.byteLength(chunk);
            if(bytes>8192){req.resume();return json({error:'配对文件过大，未导入。'},413)}
            body+=chunk;
          }
          let pair;
          try{pair=validPair(JSON.parse(body))}catch{}
          if(!pair)return json({error:'这不是可用的桌宠配对文件，未作更改。'},400);
          try{await saveAtomically(pairFile,JSON.stringify(pair))}
          catch{return json({error:'无法保存配对文件，请检查本地应用数据目录是否可写后重试。'},503)}
          if(state==='running'||state==='starting'){try{await stop();await open()}catch{}}
          return json({imported:true,...status()});
        }
        if(Number(req.headers['content-length']||0)>0||req.headers['transfer-encoding'])return json({error:'No body expected'},400);
        if(characterRoute){
          if(!isCharacter(characterRoute[1]))return json({error:'Unknown character'},404);
          const previous=settings.character;
          settings.character=characterRoute[1];
          try{await saveSettings();settingsError=''}
          catch{settings.character=previous;
            settingsError='无法保存角色选择，请检查本地应用数据目录是否可写后重试。';
            return json(status(),503)}
          window?.setCharacter?.(settings.character);
          return json(status());
        }
        if(titleRoute){
          const previous=settings.titleMode;
          settings.titleMode=titleRoute[1];
          try{await saveSettings();settingsError=''}
          catch{settings.titleMode=previous;
            settingsError='无法保存显示设置，请检查本地应用数据目录是否可写后重试。';
            return json(status(),503)}
          window?.setTitleMode?.(settings.titleMode);
          return json(status());
        }
        if(url.pathname.startsWith('/api/autostart/')){
          const value=url.pathname.endsWith('/on');
          const previous=settings.autoStart;
          settings.autoStart=value;
          try{await saveSettings();settingsError=''}
          catch{settings.autoStart=previous;settingsError='无法保存启动设置，请检查本地应用数据目录是否可写后重试。';return json(status(),503)}
          if(!value&&autoTimer){clearImmediate(autoTimer);autoTimer=undefined}
          return json(status());
        }
        try{if(url.pathname==='/api/open')await open();else await stop();return json(status())}
        catch{return json(status(),503)}
      }
      if(req.method!=='GET')return json({error:'Method not allowed'},405);
      if(url.pathname==='/'||url.pathname==='/index.html'){
        // The service page is same-origin after Magpie's page-service proxy.
        // Never reflect a caller-controlled uiOrigin into CSP: a hostile page
        // could otherwise navigate here, inject its own script, read the key,
        // and call /api/open or /api/close.
        res.setHeader('content-security-policy',sandboxCsp(local,url.searchParams.get('uiOrigin')));
        const html=(await readFile(new URL('./ui/index.html',import.meta.url),'utf8'))
          .replace('__PET_KEY__',token)
          .replace('__PET_VERSION__',VERSION)
          .replace('href="style.css"','href="style.css?v='+VERSION+'"')
          .replace('src="app.js"','src="app.js?v='+VERSION+'"');
        res.writeHead(200,{'content-type':'text/html; charset=utf-8'});return res.end(html);
      }
      const icon=url.pathname.slice(1).match(/^icons\/([a-z0-9-]+)\.png$/);
      if(icon&&iconBuffer(icon[1])){res.writeHead(200,{'content-type':'image/png'});return res.end(iconBuffer(icon[1]))}
      const sprite=url.pathname.slice(1).match(/^(mili|xigua)\.png$/);
      if(sprite){res.writeHead(200,{'content-type':'image/png'});return res.end(spriteBuffer(sprite[1]))}
      const asset=assets.get(url.pathname.slice(1));
      if(!asset)return json({error:'Not found'},404);
      res.writeHead(200,{'content-type':asset[1]});res.end(await readFile(asset[0]));
    }catch{if(!res.headersSent)json({error:'Plugin request failed'},500);else res.end()}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve)});
  if(settings.autoStart)autoTimer=setImmediate(()=>{autoTimer=undefined;if(!shuttingDown)void open().catch(()=>{})});
  let shutdown;
  return {port:server.address().port,status,open,stop,async close(){
    if(shutdown)return shutdown;
    shuttingDown=true;
    if(autoTimer){clearImmediate(autoTimer);autoTimer=undefined}
    shutdown=(async()=>{
      const ended=new Promise(resolve=>server.close(resolve));server.closeAllConnections();
      await stop();await ended;
    })();return shutdown;
  }};
}
