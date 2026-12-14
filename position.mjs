import {closeSync,fsyncSync,mkdirSync,openSync,readFileSync,renameSync,unlinkSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {basename,dirname,join} from 'node:path';

const LIMIT=10_000_000;

function validCoordinate(value){
  return Number.isFinite(value)&&Math.abs(value)<=LIMIT;
}

function positionFields(value){
  if(value===null||typeof value!=='object'||Array.isArray(value))return undefined;
  const {anchorX,bottom}=value;
  if(!validCoordinate(anchorX)||!validCoordinate(bottom))return undefined;
  return {anchorX,bottom};
}

export function readPosition(file){
  try{
    const value=JSON.parse(readFileSync(file,'utf8'));
    if(value?.schemaVersion!==1)return undefined;
    return positionFields(value);
  }catch{
    return undefined;
  }
}

export function writePosition(file,value){
  let temporaryPath;
  let descriptor;
  try{
    const position=positionFields(value);
    if(!position)return false;
    const directory=dirname(file);
    mkdirSync(directory,{recursive:true});
    const candidate=join(directory,`.${basename(file)}.${randomUUID()}.tmp`);
    descriptor=openSync(candidate,'wx',0o600);
    temporaryPath=candidate;
    writeFileSync(descriptor,JSON.stringify({
      schemaVersion:1,
      anchorX:position.anchorX,
      bottom:position.bottom
    }),{encoding:'utf8'});
    fsyncSync(descriptor);
    closeSync(descriptor);
    descriptor=undefined;
    renameSync(temporaryPath,file);
    temporaryPath=undefined;
    return true;
  }catch{
    if(descriptor!==undefined){
      try{closeSync(descriptor)}catch{}
    }
    if(temporaryPath!==undefined){
      try{unlinkSync(temporaryPath)}catch{}
    }
    return false;
  }
}
