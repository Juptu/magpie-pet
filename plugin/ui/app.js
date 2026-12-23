const $=id=>document.getElementById(id);
const key=document.querySelector('meta[name="pet-key"]').content;
const params=new URLSearchParams(location.search);
document.documentElement.dataset.theme=params.get('theme')==='dark'?'dark':'light';
const stateEl=$('state'),summaryEl=$('summary'),errorEl=$('error');
const openEl=$('open'),closeEl=$('close'),autoEl=$('autostart'),autoLabel=$('auto-label');
const hubEl=$('hub-state'),displayEl=$('display-count'),readingEl=$('reading'),noteEl=$('diagnostic-note');
const settingsErrorEl=$('settings-error'),pairFileEl=$('pair-file'),pairMessageEl=$('pair-message');
const characterEls=[...document.querySelectorAll('.character-option:not(.title-option)')];
const titleEls=[...document.querySelectorAll('.title-option')];
const previewEls={mili:document.querySelector('.pet-mili'),
  xigua:document.querySelector('.pet-xigua')};
const characterNames={mili:'米粒',xigua:'西瓜',both:'米粒和西瓜'};
const busy={control:false,setting:false,pair:false,disconnected:false};
let latest;
let refreshing=false;

const stateText=name=>({stopped:`${name}正在休息`,starting:`${name}准备出门…`,
  running:`${name}已在桌面陪伴你`,error:'桌宠未能启动'});
const hubText={
  listening:'实时采集通道已开启',
  unpaired:'尚未配对，仅显示请求记录',
  invalid:'配对文件不可用，仅显示请求记录',
  busy:'采集端口被占用，仅显示请求记录',
  error:'实时通道暂不可用，仅显示请求记录'
};
const isBusy=()=>busy.control||busy.setting||busy.pair;
const petName=()=>characterNames[latest?.character]||'米粒';

function syncControls(){
  const state=latest?.state;
  const blocked=isBusy()||busy.disconnected||!latest;
  openEl.disabled=blocked||['running','starting'].includes(state);
  closeEl.disabled=blocked||!['running','starting'].includes(state);
  autoEl.disabled=blocked;
  for(const el of characterEls)el.disabled=blocked;
  for(const el of titleEls)el.disabled=blocked;
  pairFileEl.disabled=blocked;
  document.querySelector('.file-button').classList.toggle('disabled',pairFileEl.disabled);
}
const stateLabels={question:'等待回答',approval:'等待授权',failed:'失败',running:'运行中',retrying:'重试中',completed:'已完成',stopped:'已停止',unknown:'状态未知',limited:'请求限流',interrupted:'请求中断',noResult:'无结果',httpOk:'请求成功',httpError:'请求失败'};
const stateOrder=['question','approval','failed','httpError','running','retrying','completed','stopped','limited','interrupted','noResult','unknown','httpOk'];
function drawTaskClients(clients){
  const list=$('task-clients');list.replaceChildren();
  for(const client of clients){
    const row=document.createElement('div');row.className='client';
    const top=document.createElement('div');top.className='client-top';
    const dot=document.createElement('span');dot.className='dot';dot.setAttribute('aria-hidden','true');
    if(client.online)dot.classList.add('online');
    const name=document.createElement('span');name.className='client-name';name.textContent=client.id==='pi'?'PI-Desktop':client.id==='dsh'?'DeepSeek Harness':client.label;
    top.append(dot,name);
    const detail=document.createElement('p');
    const statuses=Object.entries(client.statuses||{}).sort(([a],[b])=>stateOrder.indexOf(a)-stateOrder.indexOf(b));
    detail.textContent=statuses.length?statuses.map(([state,count])=>`${stateLabels[state]||state} · ${count}`).join('　')
      :client.online?'已连接 · 暂无任务':'未连接 · 暂无任务';
    row.append(top,detail);list.append(row);
  }
  if(!clients.length)list.textContent='目前没有可显示的客户端状态。';
}
const pageVersion=document.querySelector('.version')?.textContent.trim();
function draw(data){
  if(data.version&&pageVersion&&data.version!==pageVersion&&!sessionStorage.getItem('pet-reloaded-'+data.version)){
    sessionStorage.setItem('pet-reloaded-'+data.version,'1');location.reload();return;
  }
  latest=data;
  stateEl.textContent=stateText(characterNames[data.character]||'米粒')[data.state]||'正在连接…';
  for(const el of characterEls){
    const selected=el.dataset.character===data.character;
    el.setAttribute('aria-pressed',selected?'true':'false');
    el.classList.toggle('selected',selected);
  }
  for(const [id,el] of Object.entries(previewEls))if(el)el.hidden=data.character!=='both'&&id!==data.character;
  document.querySelector('.cat-wrap').classList.toggle('both',data.character==='both');
  for(const el of titleEls){
    const selected=el.dataset.title===(data.titleMode||'session');
    el.setAttribute('aria-pressed',selected?'true':'false');
    el.classList.toggle('selected',selected);
  }
  summaryEl.textContent=data.summary||'连接后可打开桌面浮窗。';
  errorEl.textContent=data.error||'';
  errorEl.hidden=!data.error;
  autoEl.setAttribute('aria-checked',data.autoStart?'true':'false');
  autoLabel.textContent=data.autoStart?'已开启':'已关闭';
  settingsErrorEl.textContent=data.settingsError||'';
  settingsErrorEl.hidden=!data.settingsError;
  drawTaskClients(data.taskClients||[]);
  $('gateway-count').textContent=data.counts?data.counts.gateway:'—';
  const gatewayClients=data.gatewayClients||[];
  const chips=$('gateway-clients');chips.replaceChildren();
  const colors={codex:'#10a37f',claude:'#d97757',cursor:'#6b7280',pi:'#7c5cd6',dsh:'#4d6bfe',gemini:'#4796e3',copilot:'#8957e5',windsurf:'#09b6a2',zed:'#084ccf',qwen:'#615ced',opencode:'#e67e22',openclaw:'#e5484d',trae:'#00b4a2',cline:'#5b8def',aider:'#c9a227'};
  for(const client of gatewayClients){
    const chip=document.createElement('span');chip.className='client-chip';
    chip.style.background=colors[client.id]||'#5f7a72';
    const img=document.createElement('img');img.alt='';img.src='icons/'+client.id+'.png';
    img.onerror=()=>img.remove();chip.append(img);
    const label=document.createElement('span');label.textContent=client.label;chip.append(label);
    const count=document.createElement('b');count.textContent=client.count;chip.append(count);
    chips.append(chip);
  }
  if(!gatewayClients.length)chips.textContent='近 30 分钟还没有识别到客户端请求。';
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
  }else if(data.state==='stopped')note=`桌宠关闭时暂停读取；打开${petName()}后会重新连接两路数据。`;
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
  if(isBusy()||refreshing)return;
  refreshing=true;
  try{
    const {response,data}=await request('api/status');
    if(!response.ok||typeof data.state!=='string')throw Error('status');
    busy.disconnected=false;draw(data);
  }catch{disconnected()}finally{refreshing=false}
}
async function command(path){
  if(isBusy()||busy.disconnected||!latest)return;
  busy.control=true;syncControls();
  stateEl.textContent=`正在${path==='api/open'?'打开':'关闭'}${petName()}…`;
  errorEl.textContent='';errorEl.hidden=true;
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
async function chooseCharacter(id){
  if(!characterNames[id]||latest?.character===id)return;
  busy.setting=true;syncControls();
  try{
    const {response,data}=await request(`api/character/${id}`,{method:'POST'});
    if(typeof data.state!=='string')throw Error('status');
    busy.setting=false;draw(data);
    if(!response.ok&&!data.settingsError)throw Error('status');
  }catch{busy.setting=false;disconnected()}
}
for(const el of characterEls)
  el.addEventListener('click',()=>void chooseCharacter(el.dataset.character));
async function chooseTitle(mode){
  if(latest?.titleMode===mode)return;
  busy.setting=true;syncControls();
  try{
    const {response,data}=await request(`api/title/${mode}`,{method:'POST'});
    if(typeof data.state!=='string')throw Error('status');
    busy.setting=false;draw(data);
    if(!response.ok&&!data.settingsError)throw Error('status');
  }catch{busy.setting=false;disconnected()}
}
for(const el of titleEls)
  el.addEventListener('click',()=>void chooseTitle(el.dataset.title));
openEl.addEventListener('click',()=>void command('api/open'));
closeEl.addEventListener('click',()=>void command('api/close'));
autoEl.addEventListener('click',()=>void toggleAuto());
pairFileEl.addEventListener('change',()=>void importPair());
void refresh();setInterval(refresh,2000);

// Panel pets are alive: click to pet, they hop and a heart floats up.
for(const pet of document.querySelectorAll('.pet')){
  pet.addEventListener('click',()=>{
    pet.classList.remove('petted');void pet.offsetWidth;pet.classList.add('petted');
    const heart=document.createElement('span');heart.className='heart';heart.textContent='♥';
    heart.style.left=(38+Math.random()*24)+'%';pet.append(heart);
    setTimeout(()=>heart.remove(),1100);
  });
}
