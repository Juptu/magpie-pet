import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CHARACTERS,DEFAULT_CHARACTER,characterInfo,characterName,
  isCharacter,normalizeCharacter} from './characters.mjs';

test('cast leads with 3D 米粒, adds 3D puppy 西瓜, keeps classic 2D',()=>{
  assert.deepEqual(CHARACTERS.map(c=>[c.id,c.name,c.species,c.mode]),[
    ['mili','米粒','cat','3d'],
    ['xigua','西瓜','dog','3d'],
    ['mili-2d','米粒','cat','2d']
  ]);
  assert.equal(DEFAULT_CHARACTER,'mili');
  assert.equal(characterName('xigua'),'西瓜');
  assert.equal(characterInfo('xigua').label,'西瓜 · 3D 小狗');
});

test('unknown characters fall back to 米粒 instead of breaking the pet',()=>{
  for(const value of [undefined,null,'',42,'dog','../../etc'])
    assert.equal(normalizeCharacter(value),'mili');
  assert.equal(isCharacter('xigua'),true);
  assert.equal(isCharacter('xigua-2d'),false);
});

test('native window builds both 3D pets and offers them in the menu',()=>{
  const pet3d=readFileSync(new URL('./native/Pet3D.cs',import.meta.url),'utf8');
  const window=readFileSync(new URL('./native/PetWindow.cs',import.meta.url),'utf8');
  const start=readFileSync(new URL('./native/start.ps1',import.meta.url),'utf8');
  assert.match(pet3d,/BuildMili/);
  assert.match(pet3d,/BuildXigua/);
  assert.match(pet3d,/Viewport3D/);
  assert.match(window,/角色：米粒（3D 橘猫）/);
  assert.match(window,/角色：西瓜（3D 小狗）/);
  assert.match(window,/角色：米粒（经典 2D）/);
  assert.match(start,/Pet3D\.cs/);
  assert.match(start,/-replace.*using/,'start.ps1 must strip Pet3D.cs using lines before concatenating');
});
