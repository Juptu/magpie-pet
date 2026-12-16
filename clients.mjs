// Client recognition for anything Magpie aggregates. Known desktop agents
// get a friendly label; unknown agents are still shown under a cleaned-up
// version of their own name instead of being dropped, so a new client
// Magpie supports appears on the pet without a code change here.
const known=new Map(Object.entries({
  'pi':'PI','pi-desktop':'PI','pi desktop':'PI',
  'codex':'Codex','codex-desktop':'Codex','openai-codex':'Codex',
  'claude':'Claude','claude-code':'Claude','claude-desktop':'Claude',
  'dsh':'DSH','deepseek-harness':'DSH','deepseek harness':'DSH',
  'cursor':'Cursor','opencode':'OpenCode','open-code':'OpenCode',
  'openclaw':'OpenClaw','open-claw':'OpenClaw',
  'gemini':'Gemini','gemini-cli':'Gemini','google-gemini':'Gemini',
  'copilot':'Copilot','github-copilot':'Copilot','vscode':'VS Code',
  'windsurf':'Windsurf','trae':'Trae','aider':'Aider','cline':'Cline',
  'roo':'Roo Code','roo-code':'Roo Code','continue':'Continue',
  'zed':'Zed','kiro':'Kiro','qwen':'Qwen','qwen-code':'Qwen',
  'amp':'Amp','antigravity':'Antigravity','agy':'Antigravity',
  'chatgpt':'ChatGPT','workbuddy':'WorkBuddy','codebuddy':'CodeBuddy',
  'magpie':'喜鹊','unknown':'客户端'
}));
const slug=value=>value.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,32);
const pretty=value=>value.replace(/[-_]+/g,' ').replace(/\s+/g,' ').trim()
  .split(' ').map(word=>word?word[0].toUpperCase()+word.slice(1):word).join(' ').slice(0,24);

export function normalizeClient(raw){
  const text=String(raw??'').trim();
  if(!text||text.length>64||/[\u0000-\u001f\u007f]/.test(text))return null;
  const key=text.toLowerCase();
  if(known.has(key)){
    const canonical={'pi-desktop':'pi','pi desktop':'pi','claude-code':'claude',
      'claude-desktop':'claude','deepseek-harness':'dsh','deepseek harness':'dsh',
      'codex-desktop':'codex','openai-codex':'codex','open-code':'opencode',
      'open-claw':'openclaw','gemini-cli':'gemini','google-gemini':'gemini',
      'github-copilot':'copilot','roo-code':'roo','qwen-code':'qwen','agy':'antigravity'};
    return {id:canonical[key]||slug(key)||'client',label:known.get(key)};
  }
  const id=slug(text);
  if(!id)return null;
  // Canonical ids for the live collectors stay short and stable.
  if(id==='pi-desktop')return {id:'pi',label:'PI'};
  if(id==='deepseek-harness')return {id:'dsh',label:'DSH'};
  if(id==='claude-code'||id==='claude-desktop')return {id:'claude',label:'Claude'};
  return {id,label:pretty(text)};
}
export const clientLabel=(id,label)=>label||known.get(String(id??'').toLowerCase())||pretty(String(id??'客户端'));
export const LIVE_CLIENTS=['pi','dsh'];
