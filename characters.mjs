// The solo pet's cast, all flat 2D now: 米粒 the orange cat, 西瓜 the
// puppy, or both side by side. The old 3D-era 'mili-2d' choice migrates
// to the new 2D 米粒 so saved settings keep working.
export const CHARACTERS=[
  {id:'mili',name:'米粒',species:'cat',mode:'2d',label:'米粒 · 2D 白猫'},
  {id:'xigua',name:'西瓜',species:'dog',mode:'2d',label:'西瓜 · 2D 小狗'},
  {id:'both',name:'米粒和西瓜',species:'both',mode:'2d',label:'双宠同框'}
];
export const DEFAULT_CHARACTER='both';
const byId=new Map(CHARACTERS.map(character=>[character.id,character]));
export const isCharacter=value=>byId.has(value);
export const normalizeCharacter=value=>value==='mili-2d'?'mili':isCharacter(value)?value:DEFAULT_CHARACTER;
export const characterInfo=value=>byId.get(normalizeCharacter(value));
export const characterName=value=>characterInfo(value).name;
