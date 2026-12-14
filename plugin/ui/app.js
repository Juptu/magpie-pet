const $=id=>document.getElementById(id);
const key=document.querySelector('meta[name="pet-key"]').content;
const params=new URLSearchParams(location.search);
document.documentElement.dataset.theme=params.get('theme')==='dark'?'dark':'light';
const stateEl=$('state'),summaryEl=$('summary'),errorEl=$('error');
const openEl=$('open'),closeEl=$('close'),autoEl=$('autostart'),autoLabel=$('auto-label');
const hubEl=$('hub-state'),displayEl=$('display-count'),readingEl=$('reading'),noteEl=$('diagnostic-note');
const settingsErrorEl=$('settings-error'),pairFileEl=$('pair-file'),pairMessageEl=$('pair-message');
const busy={control:false,setting:false,pair:false,disconnected:false};
let latest;

const stateText={stopped:'米粒正在休息',starting:'米粒准备出门…',running:'米粒已在桌面陪伴你',error:'桌宠未能启动'};
const hubText={
  listening:'实时采集通道已开启',
  unpaired:'尚未配对，仅显示请求记录',
  invalid:'配对文件不可用，仅显示请求记录',
  busy:'采集端口被占用，仅显示请求记录',
  error:'实时通道暂不可用，仅显示请求记录'
};
const isBusy=()=>busy.control||busy.setting||busy.pair;

function syncControls(){
  const state=latest?.state;
  const blocked=isBusy()||busy.disconnected||!latest;
  openEl.disabled=blocked||['running','starting'].includes(state);
  closeEl.disabled=blocked||!['running','starting'].includes(state);
  autoEl.disabled=blocked;
  pairFileEl.disabled=blocked;
  document.querySelector('.file-button').classList.toggle('disabled',pairFileEl.disabled);
}
function draw(data){
  latest=data;
  stateEl.textContent=stateText[data.state]||'正在连接…';
  summaryEl.textContent=data.summary||'连接后可打开桌面浮窗。';
  errorEl.textContent=data.error||'';
  errorEl.hidden=!data.error;
  autoEl.setAttribute('aria-checked',data.autoStart?'true':'false');
  autoLabel.textContent=data.autoStart?'已开启':'已关闭';
  settingsErrorEl.textContent=data.settingsError||'';
  settingsErrorEl.hidden=!data.settingsError;
  for(const app of ['pi','dsh']){
    const info=data.clients?.[app];
    $(app+'-dot').classList.toggle('online',Boolean(info?.online));
    $(app+'-state').textContent=info?.online?(info.count?`已连接 · ${info.count} 项任务`:'已连接 · 暂无任务')
      :info?.count?`未连接 · ${info.count} 项状态未知`:'未连接 · 暂无任务';
  }
  $('gateway-count').textContent=data.counts?data.counts.gateway:'—';
  hubEl.textContent=hubText[data.hub]||'等待读取';
  displayEl.textContent=data.counts?`真实任务 ${data.counts.live} 项 · 请求记录 ${data.counts.gateway} 项`
    :data.state==='stopped'?'桌宠关闭时暂停读取':'—';
  readingEl.textContent=data.reading||(data.hub?'等待首次读取':'尚未读取');
  let note='';
  if(data.hub==='listening'){
    const offline=['pi','dsh'].filter(app=>!data.clients?.[app]?.online).map(app=>app==='pi'?'PI-Desktop':'DeepSeek Harness');
    note=offline.length?`实时通道已开启。${offline.join('、')} 当前未连接，已有任务保持“状态未知”，不会用请求成功来替代。`
      :'PI-Desktop 与 DeepSeek Harness 都已连接本机采集通道。';
  }else if(data.hub==='unpaired'){
    note='没有找到可用的本机配对。真实任务状态暂不可用，喜鹊请求结果仍会更新。已安装旧采集器的话，可以在下方沿用原先的 hub.json。';
  }else if(data.hub==='invalid'){
    note='现有配对文件格式不正确，未作改动。真实任务状态暂不可用，请使用下方重新导入原先可用的 hub.json。';
  }else if(data.hub==='busy'){
    note='本机采集端口被占用。常见原因是另一份实时桌宠或旧实时监视器正在运行。只保留一份实时服务后重新打开桌宠即可重试。';
  }else if(data.hub==='error'){
    note='无法读取配对或打开实时通道，请检查本地应用数据目录的访问权限后重试。喜鹊请求结果仍会更新。';
  }else if(data.state==='stopped')note='桌宠关闭时暂停读取；打开米粒后会重新连接两路数据。';
  noteEl.textContent=note;
  syncControls();
}
function disconnected(){
  busy.disconnected=true;
  stateEl.textContent='无法连接桌宠服务';
  summaryEl.textContent='请关闭后重新打开插件页面，或重新启用此插件。';
  errorEl.textContent='';errorEl.hidden=true;
  noteEl.textContent='';
  syncControls();
}
async function request(path,options={}){
  const headers={authorization:`Bearer ${key}`,...options.headers};
  const response=await fetch(path,{...options,headers,cache:'no-store'});
  let data;
  try{data=await response.json()}catch{throw Error('桌宠服务返回了无法读取的内容。')}
  return {response,data};
}
async function refresh(){
  if(isBusy())return;
  try{
    const {response,data}=await request('api/status');
    if(!response.ok||typeof data.state!=='string')throw Error('status');
    busy.disconnected=false;draw(data);
  }catch{disconnected()}
}
async function command(path){
  busy.control=true;syncControls();
  if(path==='api/open'&&latest?.state==='error')stateEl.textContent='米粒准备再试一次…';
  try{
    const {response,data}=await request(path,{method:'POST'});
    if(typeof data.state!=='string')throw Error('status');
    busy.control=false;draw(data);
    if(!response.ok&&!data.error){errorEl.textContent='操作未能完成，请稍后重试。';errorEl.hidden=false}
  }catch{busy.control=false;disconnected()}
}
async function toggleAuto(){
  const desired=!latest?.autoStart;
  busy.setting=true;syncControls();
  try{
    const {response,data}=await request(`api/autostart/${desired?'on':'off'}`,{method:'POST'});
    if(typeof data.state!=='string')throw Error('status');
    busy.setting=false;draw(data);
    if(!response.ok&&!data.settingsError)throw Error('status');
  }catch{busy.setting=false;disconnected()}
}
async function importPair(){
  const file=pairFileEl.files?.[0];if(!file)return;
  busy.pair=true;syncControls();
  pairMessageEl.hidden=false;pairMessageEl.classList.remove('bad');pairMessageEl.textContent='正在本机读取并校验配对文件…';
  try{
    if(file.size>8192)throw Error('这个文件不像桌宠配对文件，未导入。');
    const body=await file.text();
    const {response,data}=await request('api/pair',{method:'POST',headers:{'content-type':'application/json'},body});
    if(typeof data.state!=='string')throw Error(data.error||'未能导入这个配对文件。');
    busy.pair=false;draw(data);
    pairMessageEl.textContent=data.state==='running'?'配对已保存，桌宠已重新连接。':'配对已保存，下次打开桌宠时会连接。';
  }catch(error){
    const message=error?.message&&/[\u3400-\u9fff]/.test(error.message)?error.message:'未能导入，请确认选择的是原先的 hub.json。';
    pairMessageEl.classList.add('bad');pairMessageEl.textContent=message;
  }finally{pairFileEl.value='';busy.pair=false;syncControls()}
}
openEl.addEventListener('click',()=>void command('api/open'));
closeEl.addEventListener('click',()=>void command('api/close'));
autoEl.addEventListener('click',()=>void toggleAuto());
pairFileEl.addEventListener('change',()=>void importPair());
void refresh();setInterval(refresh,2000);
