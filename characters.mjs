// The solo pet's cast. 米粒 leads in 3D, 西瓜 is the puppy, and the
// original sprite stays available for anyone who prefers the flat cat.
export const CHARACTERS=[
  {id:'mili',name:'米粒',species:'cat',mode:'3d',label:'米粒 · 3D 橘猫'},
  {id:'xigua',name:'西瓜',species:'dog',mode:'3d',label:'西瓜 · 3D 小狗'},
  {id:'mili-2d',name:'米粒',species:'cat',mode:'2d',label:'米粒 · 经典 2D'}
];
export const DEFAULT_CHARACTER='mili';
const byId=new Map(CHARACTERS.map(character=>[character.id,character]));
export const isCharacter=value=>byId.has(value);
export const normalizeCharacter=value=>isCharacter(value)?value:DEFAULT_CHARACTER;
export const characterInfo=value=>byId.get(normalizeCharacter(value));
export const characterName=value=>characterInfo(value).name;
