import {execFile} from 'node:child_process';
import {createHmac,randomBytes} from 'node:crypto';
import {existsSync} from 'node:fs';
import {delimiter,isAbsolute,join} from 'node:path';
import {promisify} from 'node:util';
import {label} from './pets.mjs';

const run=promisify(execFile);
const salt=randomBytes(32);
const windowMs=30*60*1000;
const clock=ms=>new Date(ms).toTimeString().slice(0,8);
const appAliases={
  'pi':'pi','pi-desktop':'pi','codex':'codex',
  'claude':'claude','claude-code':'claude','dsh':'dsh'
};
const appName=value=>{
  const key=String(value??'').toLowerCase();
  return Object.hasOwn(appAliases,key)?appAliases[key]:null;
};
const sessionKey=(app,id)=>createHmac('sha256',salt).update(app+':'+id).digest('hex');

function localProgram(){
  // Resolve the console executable from absolute PATH entries, never from the project.
  const program=(process.env.PATH??'').split(delimiter).map(dir=>dir.replace(/^"|"$/g,''))
    .filter(isAbsolute).map(dir=>join(dir,'magpie.com')).find(file=>existsSync(file));
  if(!program)throw Error('找不到喜鹊命令行');
  return program;
}

// Usage exports can contain quoted commas, quotes and newlines in unused columns.
function* records(csv){
  const text=csv.replace(/^\uFEFF/,'');
  let fields=[],value='',quoted=false,afterQuote=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){
      if(c!=='"')value+=c;
      else if(text[i+1]==='"'){value+='"';i++}
      else{quoted=false;afterQuote=true}
    }else if(c===','||c==='\n'||c==='\r'){
      fields.push(value);value='';afterQuote=false;
      if(c!==','){
        if(fields.length>1||fields[0])yield fields;
        fields=[];
        if(c==='\r'&&text[i+1]==='\n')i++;
      }
    }else if(afterQuote)throw Error('CSV 引号异常');
    else if(c==='"'&&!value)quoted=true;
    else value+=c;
  }
  if(quoted)throw Error('CSV 内容不完整');
  if(value||fields.length||afterQuote)yield [...fields,value];
}

function result(code){
  if(code===429)return 'limited';
  if(code===499)return 'interrupted';
  if(code>=200&&code<300)return 'httpOk';
  if(code>=400&&code<600)return 'httpError';
  return 'noResult';
}

export function parseUsage(csv,now=Date.now()){
  const input=records(csv);
  const header=input.next().value;
  const indexes=['time','agent','session','status'].map(name=>header?.indexOf(name)??-1);
  if(indexes.includes(-1))throw Error('喜鹊用量记录缺少必要字段');
  const [time,agent,session,status]=indexes;
  const groups=new Map();
  for(const fields of input){
    if(fields.length!==header.length)throw Error('喜鹊用量记录列数不符');
    const app=appName(fields[agent]);
    const id=fields[session].trim();
    if(!app||!id)continue;
    const at=Date.parse(fields[time]);
    if(!Number.isFinite(at))throw Error('喜鹊记录时间格式异常');
    if(at<now-windowMs||at>now)continue;
    const key=app+':'+id;
    const group=groups.get(key)??{app,count:0,at:-Infinity};
    group.count++;
    // The CLI returns newest first. Keep its first record for ties within one second.
    if(at>group.at){
      group.at=at;
      group.code=/^[1-5]\d\d$/.test(fields[status])?Number(fields[status]):0;
    }
    groups.set(key,group);
  }
  return Array.from(groups,([key,{app,count,at,code}])=>({
    app,sessionId:createHmac('sha256',salt).update(key).digest('hex'),recentAt:at,
    state:result(code),project:`近 30 分钟 · ${count} 次请求`,
    title:`${clock(at).replace(':','时').replace(':','分')}秒 · ${code?'HTTP '+code:'无状态码'}`
  })).sort((a,b)=>b.recentAt-a.recentAt);
}

export function parseSessions(input,now=Date.now()){
  const sessions=typeof input==='string'?JSON.parse(input):input;
  if(!Array.isArray(sessions))throw Error('喜鹊会话列表格式异常');
  const seen=new Set(),rows=[];
  for(const session of sessions){
    const app=appName(session?.agent),id=typeof session?.id==='string'?session.id.trim():'';
    if(!app||!id||id.length>256)continue;
    const at=Date.parse(session.last);
    if(!Number.isFinite(at)||at<now-windowMs||at>now)continue;
    const key=app+':'+id;
    if(seen.has(key))continue;
    seen.add(key);
    const cwd=typeof session.cwd==='string'?session.cwd.trim():'';
    const project=label(cwd.replace(/[\\/]+$/,'').split(/[\\/]/).pop()||'',id,'');
    rows.push({app,sessionId:sessionKey(app,id),recentAt:at,state:'unknown',project,title:'会话'});
  }
  return rows.sort((a,b)=>b.recentAt-a.recentAt);
}

function combine(usage,sessions){
  const catalog=new Map(sessions.map(row=>[row.app+':'+row.sessionId,row]));
  const seen=new Set();
  const recent=usage.map(row=>{
    const key=row.app+':'+row.sessionId,metadata=catalog.get(key);
    seen.add(key);
    return metadata?{...row,project:metadata.project||'',title:'会话'}:row;
  });
  for(const row of sessions){
    const key=row.app+':'+row.sessionId;
    if(!seen.has(key))recent.push(row);
  }
  return recent.sort((a,b)=>b.recentAt-a.recentAt);
}

async function readLocal(signal){
  const {stdout}=await run(localProgram(),['usage','--csv','--last','30m'],{
    signal,timeout:10000,maxBuffer:8*1024*1024,windowsHide:true,encoding:'utf8'
  });
  return stdout;
}

async function readSessionsLocal(signal){
  const {stdout}=await run(localProgram(),['sessions','--json','--limit','150'],{
    signal,timeout:10000,maxBuffer:8*1024*1024,windowsHide:true,encoding:'utf8'
  });
  return stdout;
}

export function watchMagpie({read=readLocal,readProjects=readSessionsLocal,now=Date.now,intervalMs=15000}={}){
  const controller=new AbortController();
  let rows=[],summary='读取中…',timer,pending;
  async function poll(){
    try{
      const [csv,projectData]=await Promise.all([
        read(controller.signal),
        readProjects(controller.signal).catch(()=> '[]')
      ]);
      if(controller.signal.aborted)return;
      const stamp=now();
      let projects=[];
      try{projects=parseSessions(projectData,stamp)}catch{}
      rows=combine(parseUsage(csv,stamp),projects);
      summary=rows.length?`近 30 分钟 · ${clock(stamp)} 更新`:'近 30 分钟无记录';
    }catch{
      // Errors from execFile may include the full export. Never log them or reuse old results.
      if(!controller.signal.aborted){rows=[];summary='读取失败 · 自动重试'}
    }
  }
  function refresh(){
    if(controller.signal.aborted)return Promise.resolve();
    if(pending)return pending;
    clearTimeout(timer);
    pending=poll().finally(()=>{
      pending=undefined;
      if(!controller.signal.aborted)timer=setTimeout(refresh,intervalMs);
    });
    return pending;
  }
  refresh();
  return {
    rows:()=>rows,summary:()=>summary,refresh,
    async close(){clearTimeout(timer);controller.abort();await pending;rows=[]}
  };
}
