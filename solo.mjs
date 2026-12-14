import {label} from './pets.mjs';

const clients={pi:0,codex:1,claude:2,dsh:3,opencode:4,openclaw:5};
const safeName=(value,id,fallback)=>label(value,id,fallback);
const projectName=row=>{
  const value=String(row.project??'').trim();
  return /^近 30 分钟 · \d+ 次请求$/.test(value)?'':safeName(value,String(row.sessionId??''),'');
};

export function createBubble(){
  return function assign(rows,page=0){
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
        id,title:fallback});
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
    return {lines:lines.slice(current*5,(current+1)*5),page:current,pages,
      more:Math.max(0,lines.length-5),total:lines.length};
  };
}

const item=(app,state,project)=>({app,state,project,title:'会话',sessionId:'demo-'+app});
export function soloDemo(){
  return {
    start:[item('pi','completed','个人预算'),item('codex','failed','桌宠汇总'),
      item('claude','running','周报整理')],
    wait:[item('pi','completed','个人预算'),item('codex','approval','桌宠汇总'),
      item('claude','question','周报整理')],
    green:[item('pi','completed','个人预算'),item('codex','completed','桌宠汇总'),
      item('claude','completed','周报整理')],
    next:[item('pi','running','个人预算'),item('codex','running','桌宠汇总'),
      item('claude','running','周报整理')],
    terminal:[item('pi','stopped','个人预算'),item('codex','failed','桌宠汇总'),
      item('claude','completed','周报整理')],
    unloaded:[item('pi','unknown','个人预算'),item('codex','unknown','桌宠汇总'),
      item('claude','unknown','周报整理')]
  };
}
