(async()=>{
  const theme=await magpie.ready;
  const options=await magpie.options.get();
  const port=options.port??48737;
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('插件端口无效');
  const target=new URL(magpie.service||`http://127.0.0.1:${port}/`,location.href);
  target.searchParams.set('uiOrigin',target.origin);
  target.searchParams.set('theme',theme?.dark?'dark':'light');
  location.replace(target.href);
})().catch(()=>{document.getElementById('status').textContent='无法连接桌宠服务。请检查 Node.js 24.2+，或关闭后重新启用此插件。'});
