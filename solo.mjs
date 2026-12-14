import {label} from './pets.mjs';

const clients={pi:0,codex:1,claude:2,dsh:3,opencode:4,openclaw:5};
const priority={question:0,approval:1,failed:2,httpError:2,running:3,retrying:3,completed:4,
  stopped:5,limited:6,interrupted:7,noResult:8,unknown:9,httpOk:10};
const safeName=(value,id,fallback)=>label(value,id,fallback);
const projectName=row=>{
  const value=String(row.project??'').trim();
  return /^近 30 分钟 · \d+ 次请求$/.test(value)?'':safeName(value,String(row.sessionId??''),'');
};

export function createBubble(){
  return function assign(rows,page=0,actionFor){
    const unique=new Map();
    for(const row of rows){
      const app=String(row.app??'').toLowerCase();
      if(!Object.hasOwn(clients,app))continue;
      const id=String(row.sessionId??'');
      const title=projectName(row)||(row.title==='会话'?'':safeName(row.title,id,''));
      const fallback=/^\d{1,2}时\d{2}分\d{2}秒 · (?:HTTP \d{3}|无状态码)$/.test(title)
        ?'':title;
      const key=id?`${app}:${id}`:`${app}:${title}:${row.recentAt??''}`;
      if(!unique.has(key))unique.set(key,{app,state:row.state||'unknown',recentAt:row.recentAt,
        id,source:row,title:fallback});
    }
    const compare=(a,b)=>(clients[a.app]-clients[b.app])
      ||((b.recentAt??0)-(a.recentAt??0))
      ||a.title.localeCompare(b.title,'zh-CN')
      ||a.id.localeCompare(b.id);
    const groups=new Map();
    for(const row of unique.values()){
      if(!groups.has(row.app))groups.set(row.app,[]);
      groups.get(row.app).push(row);
    }
    const groupOrder=[...groups.keys()].sort((a,b)=>clients[a]-clients[b]);
    for(const group of groups.values())group.sort(compare);
    const ordered=[...groupOrder.map(app=>groups.get(app)[0]),
      ...groupOrder.flatMap(app=>groups.get(app).slice(1))];
    const titles=new Map();
    const lines=ordered.map(row=>{
      if(row.title)return {app:row.app,state:row.state,title:row.title};
      const next=(titles.get(row.app)??0)+1;titles.set(row.app,next);
      return {app:row.app,state:row.state,title:`会话 ${String(next).padStart(2,'0')}`};
    });
    const pages=Math.max(1,Math.ceil(lines.length/5));
    const current=Math.max(0,Math.min(Number.isInteger(page)?page:0,pages-1));
    const visible=lines.slice(current*5,(current+1)*5);
    if(actionFor)visible.forEach((line,i)=>{line.dismissId=actionFor(ordered[current*5+i].source)});
    const state=[...unique.values()].filter(row=>Object.hasOwn(priority,row.state))
      .sort((a,b)=>priority[a.state]-priority[b.state])[0]?.state??(lines.length?'unknown':'idle');
    return {lines:visible,page:current,pages,state,
      more:Math.max(0,lines.length-5),total:lines.length};
  };
}

export function createTaskDismissals(){
  const dismissed=new Map();
  const key=row=>`${String(row.app??'').toLowerCase()}:${String(row.sessionId??'')}`;
  const turn=row=>String(row.turnId??row.recentAt??'');
  const sameTask=(a,b)=>key(a)===key(b)&&turn(a)===turn(b);
  return {
    sameTask,
    filter(rows){
      return rows.filter(row=>{
        const id=key(row);
        if(!row.sessionId||!dismissed.has(id))return true;
        if(dismissed.get(id)===turn(row))return false;
        dismissed.delete(id);
        return true;
      });
    },
    dismiss(target,rows){
      if(!target?.sessionId)return false;
      const row=rows.find(item=>sameTask(item,target));
      if(!row)return false;
      dismissed.set(key(row),turn(row));
      return true;
    }
  };
}

const item=(app,state,project,turnId='first')=>({app,state,project,title:'会话',sessionId:'demo-'+app,turnId});
export function soloDemo(){
  const nextItem=(app,state,project)=>item(app,state,project,'next');
  return {
    start:[item('pi','completed','个人预算'),item('codex','failed','桌宠汇总'),
      item('claude','running','周报整理')],
    wait:[item('pi','completed','个人预算'),item('codex','approval','桌宠汇总'),
      item('claude','question','周报整理')],
    green:[item('pi','completed','个人预算'),item('codex','completed','桌宠汇总'),
      item('claude','completed','周报整理')],
    next:[nextItem('pi','running','个人预算'),nextItem('codex','running','桌宠汇总'),
      nextItem('claude','running','周报整理')],
    terminal:[nextItem('pi','stopped','个人预算'),nextItem('codex','failed','桌宠汇总'),
      nextItem('claude','completed','周报整理')],
    unloaded:[nextItem('pi','unknown','个人预算'),nextItem('codex','unknown','桌宠汇总'),
      nextItem('claude','unknown','周报整理')]
  };
}
