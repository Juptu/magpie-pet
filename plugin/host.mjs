import {createPetService} from './service.mjs';

const port=Number(process.argv[2]??48737),parent=process.ppid;
let service,retry,closed=false;
async function start(){
  if(closed)return;
  try{
    const created=await createPetService({port});
    if(closed){await created.close();return}
    service=created;
    process.stdout.write(JSON.stringify({port:service.port})+'\n');
  }catch(error){
    if(error.code==='EADDRINUSE'){
      retry=setTimeout(start,1000);
    }else{process.stderr.write('桌宠插件服务启动失败。\n');void stop(1)}
  }
}
async function stop(code=0){
  if(closed)return;closed=true;clearTimeout(retry);clearInterval(watchParent);
  await service?.close().catch(()=>{});process.exit(code);
}
const watchParent=setInterval(()=>{
  try{process.kill(parent,0)}catch{void stop()}
},2000);
process.stdin.resume();process.stdin.on('end',()=>void stop());
process.once('SIGINT',()=>void stop());process.once('SIGTERM',()=>void stop());
await start();
