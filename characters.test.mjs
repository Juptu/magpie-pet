import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CHARACTERS,DEFAULT_CHARACTER,characterInfo,characterName,
  isCharacter,normalizeCharacter} from './characters.mjs';
import {normalizeClient,clientLabel} from './clients.mjs';
import {createBubble} from './solo.mjs';

test('cast is flat 2D: 米粒, 西瓜, or both together by default',()=>{
  assert.deepEqual(CHARACTERS.map(c=>[c.id,c.name,c.species,c.mode]),[
    ['mili','米粒','cat','2d'],
    ['xigua','西瓜','dog','2d'],
    ['both','米粒和西瓜','both','2d']
  ]);
  assert.equal(DEFAULT_CHARACTER,'both');
  assert.equal(characterName('xigua'),'西瓜');
  assert.equal(characterInfo('both').label,'双宠同框');
});

test('old 3D-era choices migrate instead of breaking the pet',()=>{
  assert.equal(normalizeCharacter('mili-2d'),'mili');
  for(const value of [undefined,null,'',42,'dog','../../etc'])
    assert.equal(normalizeCharacter(value),'both');
  assert.equal(isCharacter('both'),true);
  assert.equal(isCharacter('mili-2d'),false);
});

test('native window draws both 2D pets bigger and offers them in the menu',()=>{
  const pet2d=readFileSync(new URL('./native/Pet2D.cs',import.meta.url),'utf8');
  const window=readFileSync(new URL('./native/PetWindow.cs',import.meta.url),'utf8');
  const start=readFileSync(new URL('./native/start.ps1',import.meta.url),'utf8');
  assert.match(pet2d,/BuildMili/);
  assert.match(pet2d,/BuildXigua/);
  assert.doesNotMatch(pet2d,/Media3D|Viewport3D/);
  assert.match(window,/角色：双宠同框/);
  assert.match(window,/角色：米粒（2D 白猫）/);
  assert.match(window,/角色：西瓜（2D 小狗）/);
  assert.match(start,/Pet2D\.cs/);
  assert.match(start,/-replace.*using/,'start.ps1 must strip Pet2D.cs using lines before concatenating');
});

test('known and unknown Magpie clients are all recognized',()=>{
  assert.deepEqual(normalizeClient('pi-desktop'),{id:'pi',label:'PI'});
  assert.deepEqual(normalizeClient('Codex'),{id:'codex',label:'Codex'});
  assert.deepEqual(normalizeClient('claude-desktop'),{id:'claude',label:'Claude'});
  assert.deepEqual(normalizeClient('cursor'),{id:'cursor',label:'Cursor'});
  assert.deepEqual(normalizeClient('some-new-agent'),{id:'some-new-agent',label:'Some New Agent'});
  assert.equal(normalizeClient(''),null);
  assert.equal(clientLabel('opencode'),'OpenCode');
});

test('bubble sorts by urgency across clients and summarizes smartly',()=>{
  const bubble=createBubble();
  const view=bubble([
    {app:'cursor',state:'running',title:'a',sessionId:'1',recentAt:3},
    {app:'codex',state:'question',title:'b',sessionId:'2',recentAt:1},
    {app:'some-new-agent',state:'failed',title:'c',sessionId:'3',recentAt:2},
    {app:'pi',state:'completed',title:'d',sessionId:'4',recentAt:4}
  ]);
  assert.deepEqual(view.lines.map(line=>line.app),['codex','some-new-agent','cursor','pi']);
  assert.equal(view.summary,'4 个客户端 · 1 等你 · 1 失败 · 1 运行中 · 1 已完成');
  assert.equal(view.attention,2);
  assert.equal(view.state,'question');
});
