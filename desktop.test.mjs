import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempDisposableSync,copyFileSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {connect} from 'node:net';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {openDesktop} from './desktop.mjs';
import {listen} from './hub.mjs';
import {newKeys} from './build.mjs';
import {runDemo} from './demo.mjs';
import bridge from './bridge.cjs';
import {sprites,frames as spriteFrames} from './sprites.mjs';
import {icons} from './icons.mjs';

const nativeSource=process.env.PET_TEST_NATIVE_SOURCE||fileURLToPath(new URL('./native/',import.meta.url));

function resourceFixture(t,{badAtlas=false,missingAtlas=false,badSprites=false,missingSprites=false,
  missingIdle=false,mainSprite=false,badIcon=false,missingIcon=false}={}){
  const temp=mkdtempDisposableSync(join(tmpdir(),'pet-resource-'));
  t.after(()=>temp.remove());
  const native=join(temp.path,'native'),spriteDir=join(temp.path,'sprites'),iconDir=join(spriteDir,'icons');
  const output=join(temp.path,'output');
  mkdirSync(native,{recursive:true});mkdirSync(iconDir,{recursive:true});mkdirSync(output,{recursive:true});
  for(const file of ['start.ps1','PetWindow.cs','Pet2D.cs'])
    copyFileSync(join(nativeSource,file),join(native,file));
  const atlas=join(native,'cats.png');
  if(badAtlas)writeFileSync(atlas,Buffer.from('broken atlas'));
  else if(!missingAtlas)copyFileSync(new URL('./native/cats.png',import.meta.url),atlas);
  for(const pet of ['mili','xigua']){
    if(missingSprites)continue;
    if(badSprites)writeFileSync(join(spriteDir,pet+'.png'),Buffer.from('broken sprite'));
    else if(!missingIdle||mainSprite)writeFileSync(join(spriteDir,pet+'.png'),Buffer.from(sprites[pet],'base64'));
    for(const [state,data] of Object.entries(spriteFrames[pet])){
      if(missingIdle&&state==='idle')continue;
      writeFileSync(join(spriteDir,pet+'-'+state+'.png'),badSprites?Buffer.from('broken frame'):Buffer.from(data,'base64'));
    }
  }
  if(badIcon)writeFileSync(join(iconDir,'codex.png'),Buffer.from('broken icon'));
  else if(!missingIcon)writeFileSync(join(iconDir,'codex.png'),Buffer.from(icons.codex,'base64'));
  const shell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  return {temp,spriteDir,output,native,shell};
}

function runNativeFixture(fixture,frames){
  const args=['-NoProfile','-NonInteractive','-STA','-File',join(fixture.native,'start.ps1'),'-Evidence',fixture.output];
  return spawnSync(fixture.shell,args,{input:frames.map(frame=>JSON.stringify(frame)).join('\n')+'\n',
    encoding:'utf8',timeout:30000,windowsHide:true,
    env:{...process.env,MAGPIE_PET_SPRITES:fixture.spriteDir}});
}

const nativeFrame=(overrides={})=>({slots:[{app:'pi',state:'running',title:'任务',project:'项目'}],
  soloLines:[],placement:null,online:['pi'],demo:false,paused:false,solo:true,more:0,step:1,total:1,
  page:0,pages:1,totalRows:0,attention:0,waiting:0,working:0,probe:'resourceProbe',...overrides});

const native={skip:process.platform!=='win32',timeout:35000};
function evidence(t){
  if(process.env.PET_TEST_OUTPUT)return process.env.PET_TEST_OUTPUT;
  const temp=mkdtempDisposableSync(join(tmpdir(),'magpie-pet-'));
  t.after(()=>temp.remove());
  return temp.path;
}
async function released(port){
  const socket=connect({port,host:'127.0.0.1'});
  const [error]=await once(socket,'error');
  assert.equal(error.code,'ECONNREFUSED');
}

test('live signed snapshots reach the native window; resizing, interaction, disconnect and close',native,async t=>{
  const output=evidence(t),keys=newKeys(),hub=await listen({keys,port:0});
  const links=['pi','dsh'].map(app=>bridge.connect(app,undefined,{port:hub.port,key:keys[app]}));
  const window=openDesktop({hub,output});
  t.after(async()=>{await window.stop();await Promise.all(links.map(link=>link.close()))});
  const empty=await window.probe('empty');
  assert.ok(empty.handle && empty.topmost && empty.transparent && empty.noActivate && empty.toolWindow);
  assert.equal(empty.taskbar,false);
  assert.equal(empty.count,5);
  assert.ok(empty.lessVisible&&empty.moreVisible);
  assert.deepEqual(empty.apps,Array(5).fill(''));
  assert.deepEqual(empty.online,[]);
  const row=(id,state)=>({sessionId:id,turnId:'private-turn',project:'C:\\private-parent\\工作台',title:'测试 <样例> & A',state});
  links[0].set(row('private-id','approval'));
  links[1].set(row('private-id','question'));
  for(const [id,state] of ['running','completed','failed','unknown'].entries())links[1].set(row(String(id),state));
  await Promise.all(links.map(link=>link.flush()));
  const full=await window.probe('live','pet');
  assert.deepEqual(full.states,['等待回答','等待授权','运行失败','运行中','已完成']);
  assert.deepEqual(full.apps,['DSH','PI','DSH','DSH','DSH']);
  assert.equal(full.more,1);
  assert.ok(full.heart && full.fits);
  assert.match(full.tip,/工作台.*测试 <样例> & A/s);
  assert.doesNotMatch(JSON.stringify(full),/private-|[a-f0-9]{64}/);
  assert.ok(readFileSync(join(output,'live.png')).length>5000);
  for(let i=0;i<4;i++)await window.probe('less'+i,'less');
  const one=await window.probe('one');
  assert.ok(one.fits && one.width<full.width);
  assert.equal(one.count,1);
  assert.equal(one.more,5);
  for(let k=0;k<2;k++){
    for(let i=k?5:1;i<256;i++)links[k].set(row('extra-'+i,'completed'));
  }
  await Promise.all(links.map(link=>link.flush()));
  const crowded=await window.probe('crowded');
  assert.equal(crowded.more,511);
  assert.ok(crowded.fits);
  await window.probe('plus','more');
  assert.equal((await window.probe('two')).count,2);
  await Promise.all(links.map(link=>link.close()));
  const offline=await window.probe('offline');
  assert.deepEqual(offline.states,['状态未知','状态未知']);
  assert.ok(offline.apps.every(app=>app==='PI'||app==='DSH'));
  assert.deepEqual(offline.online,[]);
  await window.probe('exit','exit');
  await window.done;
  await released(hub.port);
});

test('isolated collector demo uses the same WPF view, pauses, steps and exits on EOF',native,async t=>{
  const output=evidence(t),{frames}=await runDemo({detail:true});
  const window=openDesktop({frames,output,stepMs:60000});
  t.after(()=>window.stop());
  const start=await window.probe('demo','pause');
  assert.ok(start.demo && start.fits);
  assert.deepEqual(start.states.slice(0,2),['运行中','运行中']);
  await window.probe('next','next');
  const wait=await window.probe('wait');
  assert.ok(wait.paused && wait.fits);
  assert.deepEqual(wait.states.slice(0,2).sort(),['等待回答','等待授权'].sort());
  for(let i=0;i<4;i++)await window.probe('rest'+i,'less');
  await window.probe('resume','pause');
  const narrow=await window.probe('narrow');
  assert.ok(narrow.fits && !narrow.paused && narrow.count===1);
  await window.stop();
  await window.done;
});

test('unexpected WPF failure releases the active hub',native,async t=>{
  const hub=await listen({keys:newKeys(),port:0});
  const window=openDesktop({hub,output:join(evidence(t),'missing-directory')});
  await Promise.all([assert.rejects(window.done),assert.rejects(window.probe('error'))]);
  await released(hub.port);
});

test('native assets fail closed to placeholders and unknown states stay safe',{
  skip:process.platform!=='win32',timeout:120000
},async t=>{
  for(const options of [{missingIdle:true},{missingIdle:true,mainSprite:true},{missingSprites:true},{badSprites:true},
    {missingAtlas:true},{badAtlas:true},{missingIcon:true},{badIcon:true}]){
    await t.test(JSON.stringify(options),t=>{
      const fixture=resourceFixture(t,options);
      const healthy=nativeFrame({soloLines:[{app:'codex',label:'Codex',state:'running',title:'任务',dismissId:'1'}],
        attention:0,working:1});
      const result=runNativeFixture(fixture,[healthy]);
      assert.equal(result.error,undefined,`fixture ${JSON.stringify(options)} timed out`);
      assert.equal(result.status,0,`fixture ${JSON.stringify(options)} failed: ${result.stderr}`);
      const probe=result.stdout.split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line))
        .find(message=>message.probe==='resourceProbe');
      assert.ok(probe,`fixture ${JSON.stringify(options)} did not answer its probe`);
      assert.equal(probe.states[0],'进行中');
      assert.ok(readFileSync(join(fixture.output,'resourceProbe.png')).length>5000);
    });
  }
  for(const state of ['new-state',null]){
    await t.test(`unknown state ${String(state)} has a safe palette`,t=>{
      const fixture=resourceFixture(t);
      const unknown=runNativeFixture(fixture,[nativeFrame({
        slots:[{app:'pi',state,title:'任务',project:'项目'}],
        soloLines:[{app:'codex',label:'Codex',state,title:'任务',dismissId:'1'}]
      })]);
      assert.equal(unknown.error,undefined,'unknown-state fixture timed out');
      assert.equal(unknown.status,0,`unknown state crashed native window: ${unknown.stderr}`);
      const probe=unknown.stdout.split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line))
        .find(message=>message.probe==='resourceProbe');
      assert.equal(probe.states[0],'状态未知');
    });
  }
});

test('a missing requested pose falls back to idle and httpOk does not celebrate',{
  skip:process.platform!=='win32',timeout:30000
},t=>{
  const temp=mkdtempDisposableSync(join(tmpdir(),'pet-pose-fallback-'));
  t.after(()=>temp.remove());
  const sprites=join(temp.path,'sprites');mkdirSync(sprites,{recursive:true});
  writeFileSync(join(sprites,'mili-idle.png'),Buffer.from(spriteFrames.mili.idle,'base64'));
  writeFileSync(join(sprites,'mili-down.png'),Buffer.from(spriteFrames.mili.down,'base64'));
  writeFileSync(join(sprites,'mili-happy.png'),Buffer.from(spriteFrames.mili.happy,'base64'));
  const firstFrame=join(temp.path,'first-frame');mkdirSync(firstFrame,{recursive:true});
  writeFileSync(join(firstFrame,'mili-down.png'),Buffer.from(spriteFrames.mili.down,'base64'));
  const pet2d=join(fileURLToPath(new URL('.',import.meta.url)),'native','Pet2D.cs');
  const quote=value=>`'${value.replace(/'/g,"''")}'`;
  const script=`$ErrorActionPreference='Stop';\nAdd-Type -AssemblyName PresentationFramework,PresentationCore,WindowsBase,System.Xaml;\n$source=[IO.File]::ReadAllText(${quote(pet2d)});\n`+
    `$references=@([System.Windows.Window].Assembly.Location,[System.Windows.Media.Brushes].Assembly.Location,[System.Windows.Threading.Dispatcher].Assembly.Location,[System.Xaml.XamlReader].Assembly.Location,'System.dll','System.Core.dll');\n`+
    `Add-Type -TypeDefinition $source -ReferencedAssemblies $references;\n$rig=[Pet2D]::BuildMili(${quote(sprites)});\n`+
    `[Pet2D]::Animate($rig,'failed',$false,$false,1,0); Write-Output $rig.Frame;\n`+
    `[Pet2D]::Animate($rig,'running',$false,$false,2,0); Write-Output $rig.Frame;\n`+
    `[Pet2D]::Animate($rig,'httpOk',$false,$false,10,0); Write-Output ('httpOk:'+$rig.Frame+':'+($rig.Lift.Y -lt -1));\n`+
    `[Pet2D]::Animate($rig,'completed',$false,$false,10,0); Write-Output ('completed:'+$rig.Frame+':'+($rig.Lift.Y -lt -1));\n$fallback=[Pet2D]::BuildMili(${quote(firstFrame)}); Write-Output ('first-frame:'+([Object]::ReferenceEquals($fallback.Frames['idle'],$fallback.Frames['down'])));`;
  const shell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const result=spawnSync(shell,['-NoProfile','-NonInteractive','-STA','-Command',script],
    {encoding:'utf8',timeout:25000,windowsHide:true});
  assert.equal(result.error,undefined,'pose fallback fixture timed out');
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(result.stdout.trim().split(/\r?\n/),['down','idle','httpOk:idle:False','completed:happy:True','first-frame:True']);
});

test('pet rig does not add a standalone ground shadow',{
  skip:process.platform!=='win32',timeout:30000
},t=>{
  const fixture=resourceFixture(t);
  const pet2d=join(fixture.native,'Pet2D.cs');
  const quote=value=>`'${value.replace(/'/g,"''")}'`;
  const script=`$ErrorActionPreference='Stop';\nAdd-Type -AssemblyName PresentationFramework,PresentationCore,WindowsBase,System.Xaml;\n`+
    `$source=[IO.File]::ReadAllText(${quote(pet2d)});\n`+
    `$references=@([System.Windows.Window].Assembly.Location,[System.Windows.Media.Brushes].Assembly.Location,[System.Windows.Threading.Dispatcher].Assembly.Location,[System.Xaml.XamlReader].Assembly.Location,'System.dll','System.Core.dll');\n`+
    `Add-Type -TypeDefinition $source -ReferencedAssemblies $references;\n$rig=[Pet2D]::BuildMili(${quote(fixture.spriteDir)}); Write-Output $rig.Root.Children.Count;`;
  const result=spawnSync(fixture.shell,['-NoProfile','-NonInteractive','-STA','-Command',script],
    {encoding:'utf8',timeout:25000,windowsHide:true});
  assert.equal(result.error,undefined,'rig shadow fixture timed out');
  assert.equal(result.status,0,result.stderr);
  assert.equal(Number(result.stdout.trim()),2,'only the front/back pet images should be in the rig root');
});
