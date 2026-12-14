const rank={question:0, approval:1, failed:2, running:3, retrying:3, completed:4, stopped:5, unknown:6};
const identity=row=>`${row.app}:${row.sessionId}`;
const privateText=/[\u0000-\u001f\u007f-\u009f\\/:=@]|bearer\s|api[ _-]?key|password|secret|token\b|密码|密钥|凭证|sk-|gh[pousr]_|[\w-]{32}/iu;
export function label(text,id,fallback){
  id=String(id??'');
  if(!text||privateText.test(text)||text===id||text===id.slice(0,8)
    ||(id.length>=8&&text.includes(id)))return fallback;
  return text;
}

// Rank the visible set, not the positions. Only vacated seats get new owners.
export function createBoard(){
  let seats=[];
  return function assign(rows,count=5){
    if(!Number.isInteger(count)||count<1||count>5)throw new RangeError('猫咪数量应为 1 至 5');
    const current=seats.slice(0,count);
    const seated=row=>Number(current.includes(identity(row)));
    const selected=rows.slice().sort((a,b)=>{
      const priority=a.recentAt===undefined?rank[a.state]-rank[b.state]:b.recentAt-a.recentAt;
      return priority||seated(b)-seated(a);
    }).slice(0,count);
    const byId=new Map(selected.map(row=>[identity(row),row]));
    const newcomers=selected.filter(row=>!seated(row)).map(identity);
    seats=Array.from({length:count},(_,i)=>byId.has(current[i])?current[i]:newcomers.shift());
    const slots=seats.map(id=>{
      if(!id)return null;
      const {app,state,title,project,sessionId}=byId.get(id);
      return {app,state,title:label(title,sessionId,'会话'),project:label(project,sessionId,'')};
    });
    return {slots,more:rows.length-selected.length};
  };
}
