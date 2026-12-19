import {readFile} from 'node:fs/promises';
import bridge from '../bridge.cjs';
import {normalizeClient,clientLabel} from '../clients.mjs';
import {listen} from '../hub.mjs';
import {watchMagpie} from '../magpie.mjs';

export const liveApps=['pi','dsh'];

export function validPair(value){
  const port=value?.port;
  if(!bridge.isKey(value?.keys?.pi)||!bridge.isKey(value?.keys?.dsh)
    ||value.keys.pi===value.keys.dsh||!Number.isInteger(port)||port<1||port>65535)return undefined;
  return {keys:{pi:value.keys.pi,dsh:value.keys.dsh},port};
}

async function readPair(files){
  let text;
  for(const file of Array.isArray(files)?files:[files]){
    try{text=await readFile(file,'utf8');break}
    catch(error){if(error.code!=='ENOENT')return {state:'error'};text=undefined}
  }
  if(text===undefined)return {state:'unpaired'};
  try{
    const pair=validPair(JSON.parse(text));
    return pair?{state:'ok',...pair}:{state:'invalid'};
  }catch{return {state:'invalid'}}
}

// One display source for both real turn states and Magpie's request results.
// Only validated display rows leave this module; pair files and keys stay local.
export async function createMergedSource({pairFile,usage=watchMagpie,listenHub=listen}={}){
  const gateway=usage();
  let hub,closed=false,closing,state='unpaired';
  const pair=await readPair(pairFile);
  if(pair.state==='ok'){
    try{hub=await listenHub({keys:pair.keys,port:pair.port});state='listening'}
    catch(error){state=error?.code==='EADDRINUSE'?'busy':'error'}
  }else state=pair.state;

  function gatewayRows(){return gateway?.rows?.()??[]}
  function liveRows(){return hub?.rows?.()??[]}
  function rows(){
    const gatewayOnly=state==='listening';
    return [...liveRows(),...gatewayRows().filter(row=>!(gatewayOnly&&liveApps.includes(row.app)))];
  }
  function taskClients(){
    const online=hub?.online?.()??[];
    const rank={question:0,approval:1,failed:2,httpError:2,running:3,retrying:3,completed:4,stopped:5,limited:6,interrupted:7,noResult:8,unknown:9,httpOk:10};
    const clients=new Map();
    for(const row of rows().slice().sort((a,b)=>(rank[a.state]??9)-(rank[b.state]??9)||(b.recentAt??0)-(a.recentAt??0))){
      const client=normalizeClient(row.app);
      if(!client)continue;
      const current=clients.get(client.id)??{id:client.id,label:clientLabel(client.id,row.label||client.label),count:0,statuses:{},online:online.includes(client.id)};
      const status=row.state||'unknown';
      current.count++;
      current.statuses[status]=(current.statuses[status]??0)+1;
      clients.set(client.id,current);
    }
    for(const id of liveApps)if(online.includes(id)&&!clients.has(id))
      clients.set(id,{id,label:clientLabel(id),count:0,statuses:{},online:true});
    return [...clients.values()];
  }
  function report(){
    const online=hub?.online?.()??[];
    const live=liveRows(),request=gatewayRows();
    return {
      hub:state,
      clients:Object.fromEntries(liveApps.map(app=>[app,{
        online:online.includes(app),count:live.filter(row=>row.app===app).length
      }])),
      counts:{live:live.length,gateway:rows().length-live.length},
      taskClients:taskClients(),
      gatewayClients:[...new Map(request.map(row=>[row.app,row.label||row.app])).entries()]
        .map(([app,label])=>({app,label,count:request.filter(row=>row.app===app).length})),
      reading:gateway?.summary?.()??''
    };
  }
  function summary(){
    const reading=gateway?.summary?.()??'';
    if(state!=='listening')return reading;
    const {live,gateway:request}=report().counts;
    return `真实任务 ${live} 项 · 喜鹊请求 ${request} 项${reading?` · ${reading}`:''}`;
  }
  async function close(){
    if(closing)return closing;
    closing=(async()=>{
      closed=true;
      await Promise.allSettled([hub?.close?.(),gateway?.close?.()]);
      hub=undefined;
    })();
    return closing;
  }
  return {rows,summary,report,close,ready:Promise.resolve(),closed:()=>closed};
}
