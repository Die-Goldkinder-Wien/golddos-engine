import {readFile,realpath,readdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {packageURL} from '../web/engine/content.js';
import {schemaSets} from '../web/contracts/validate.js';

/** Recheck a self-contained assembled directory without network access (including unexpected files). */
export async function verifyRelease(dir){
  const root=await realpath(resolve(dir)),r=JSON.parse(await readFile(join(root,'release.json')));
  if(r.format!==1||!schemaSets.includes(r.schemaSet)||!r.sha256?.['index.html']||!r.sha256['content/manifest.json'])throw Error('Invalid release inventory.');
  const actual=new Set();
  async function walk(prefix){
    for(const entry of await readdir(join(root,prefix),{withFileTypes:true})){
      const key=prefix+entry.name;
      if(entry.isDirectory())await walk(key+'/');
      else if(entry.isFile())actual.add(key);
      else throw Error(`Unexpected non-file in release: ${key}`);
    }
  }
  await walk('');actual.delete('release.json');
  for(const [key,expected] of Object.entries(r.sha256)){
    packageURL('https://release.invalid/',key);
    if(!actual.delete(key))throw Error(`Missing release file: ${key}`);
    if(createHash('sha256').update(await readFile(join(root,key))).digest('hex')!==expected)throw Error(`Integrity mismatch: ${key}`);
  }
  if(actual.size)throw Error(`Unlisted release file: ${[...actual][0]}`);
  const m=JSON.parse(await readFile(join(root,'content/manifest.json')));
  if(m.packageId!==r.packageId||m.revision!==r.revision||m.schemaSet!==r.schemaSet)throw Error('Release identity mismatch.');
  return {packageId:r.packageId,revision:r.revision,files:Object.keys(r.sha256).length};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(await verifyRelease(process.argv[2]));
