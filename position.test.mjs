import test from 'node:test';
import assert from 'node:assert/strict';
import fs,{mkdtempSync,mkdirSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {readPosition,writePosition} from './position.mjs';

function temporaryDirectory(t){
  const directory=mkdtempSync(join(tmpdir(),'magpie-position-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  return directory;
}

test('writes nested position files and reads finite negative coordinates',t=>{
  const file=join(temporaryDirectory(t),'nested','state','position.json');
  assert.equal(writePosition(file,{anchorX:-1920,bottom:-24}),true);
  assert.deepEqual(readPosition(file),{anchorX:-1920,bottom:-24});
  assert.deepEqual(JSON.parse(readFileSync(file,'utf8')),
    {schemaVersion:1,anchorX:-1920,bottom:-24});
});

test('persists only the version and position coordinates',t=>{
  const file=join(temporaryDirectory(t),'position.json');
  assert.equal(writePosition(file,{
    anchorX:320,bottom:40,title:'private title',task:{id:'private task'},extra:'discard me'
  }),true);
  const stored=JSON.parse(readFileSync(file,'utf8'));
  assert.deepEqual(stored,{schemaVersion:1,anchorX:320,bottom:40});
  assert.deepEqual(readPosition(file),{anchorX:320,bottom:40});
});

test('accepts inclusive coordinate bounds and finite fractions',t=>{
  const file=join(temporaryDirectory(t),'position.json');
  for(const position of [
    {anchorX:-10000000,bottom:10000000},
    {anchorX:10000000,bottom:-10000000},
    {anchorX:-0.5,bottom:0.25}
  ]){
    assert.equal(writePosition(file,position),true);
    assert.deepEqual(readPosition(file),position);
  }
});

test('captures each supplied coordinate once before validation and serialization',t=>{
  const file=join(temporaryDirectory(t),'position.json');
  let reads=0;
  assert.equal(writePosition(file,{
    get anchorX(){return reads++===0?24:'private task'},bottom:12,
    toJSON(){return {title:'private title'}}
  }),true);
  assert.deepEqual(readPosition(file),{anchorX:24,bottom:12});
});

test('returns only coordinates when the input file includes extra body fields',t=>{
  const file=join(temporaryDirectory(t),'position.json');
  writeFileSync(file,JSON.stringify({
    schemaVersion:1,anchorX:-960,bottom:80,title:'private title',task:'private task'
  }));
  assert.deepEqual(readPosition(file),{anchorX:-960,bottom:80});
});

test('missing, malformed, unsupported and out-of-range files read as undefined',t=>{
  const file=join(temporaryDirectory(t),'position.json');
  assert.equal(readPosition(file),undefined);
  for(const contents of [
    '{broken json',
    'null',
    '{"schemaVersion":2,"anchorX":0,"bottom":0}',
    '{"schemaVersion":1,"anchorX":10000001,"bottom":0}',
    '{"schemaVersion":1,"anchorX":0,"bottom":-1e999}',
    '{"schemaVersion":1,"anchorX":"10","bottom":0}'
  ]){
    writeFileSync(file,contents);
    assert.equal(readPosition(file),undefined,contents);
  }
});

test('rejects invalid values and leaves a previous valid position intact',t=>{
  const file=join(temporaryDirectory(t),'position.json');
  const original={anchorX:-800,bottom:120};
  assert.equal(writePosition(file,original),true);
  for(const value of [
    {anchorX:NaN,bottom:0},
    {anchorX:Infinity,bottom:0},
    {anchorX:-10000001,bottom:0},
    {anchorX:0,bottom:-10000001},
    {anchorX:0,bottom:10000001},
    {anchorX:0,bottom:-Infinity},
    {anchorX:0,bottom:NaN},
    {anchorX:'12',bottom:0},
    {anchorX:0},
    [],
    undefined,
    null
  ]){
    assert.equal(writePosition(file,value),false);
    assert.deepEqual(readPosition(file),original);
  }
});

test('returns false and removes its temporary output when replacement fails',t=>{
  const directory=temporaryDirectory(t),file=join(directory,'position.json');
  mkdirSync(file);
  assert.equal(writePosition(file,{anchorX:12,bottom:34}),false);
  assert.deepEqual(readdirSync(directory),['position.json']);
});

test('replaces from the same directory only after a complete output is available',t=>{
  const directory=temporaryDirectory(t),file=join(directory,'position.json');
  const original={schemaVersion:1,anchorX:-800,bottom:120};
  writeFileSync(file,JSON.stringify(original));
  const rename=fs.renameSync;
  let before;
  t.mock.method(fs,'renameSync',(temporary,target)=>{
    before={
      directory:dirname(temporary),target,
      old:JSON.parse(readFileSync(file,'utf8')),
      next:JSON.parse(readFileSync(temporary,'utf8'))
    };
    return rename(temporary,target);
  });
  syncBuiltinESMExports();
  t.after(()=>{t.mock.restoreAll();syncBuiltinESMExports()});
  assert.equal(writePosition(file,{anchorX:240,bottom:60}),true);
  assert.deepEqual(before,{
    directory,target:file,old:original,
    next:{schemaVersion:1,anchorX:240,bottom:60}
  });
  assert.deepEqual(readPosition(file),{anchorX:240,bottom:60});
  assert.deepEqual(readdirSync(directory),['position.json']);
});

for(const failure of ['writeFileSync','renameSync']){
  test(`${failure} failure keeps an old valid file and leaves no temporary output`,t=>{
    const directory=temporaryDirectory(t),file=join(directory,'position.json');
    const contents='{"schemaVersion":1,"anchorX":-800,"bottom":120}';
    writeFileSync(file,contents);
    t.mock.method(fs,failure,()=>{throw Error('injected disk failure')});
    syncBuiltinESMExports();
    t.after(()=>{t.mock.restoreAll();syncBuiltinESMExports()});
    assert.equal(writePosition(file,{anchorX:240,bottom:60}),false);
    assert.equal(readFileSync(file,'utf8'),contents);
    assert.deepEqual(readPosition(file),{anchorX:-800,bottom:120});
    assert.deepEqual(readdirSync(directory),['position.json']);
  });
}
