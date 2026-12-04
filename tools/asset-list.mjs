// Read-only production handoff: node tools/asset-list.mjs web/content-test/probeauftrag chapter:collection
import {readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {openPackage} from '../web/engine/content.js';
import {compileContracts,schemaSets} from '../web/contracts/validate.js';

const [dir,chapter]=process.argv.slice(2);
if(!dir)throw Error('Usage: node tools/asset-list.mjs CONTENT_DIRECTORY [chapter:id]');
const base=resolve(dir),{schemaSet}=JSON.parse(await readFile(join(base,'manifest.json')));
if(!schemaSets.includes(schemaSet))throw Error('Unknown installed contract.');
const contracts=compileContracts(...await Promise.all(['schema','catalogue'].map(async name=>
  JSON.parse(await readFile(new URL(`../web/contracts/${schemaSet}/${name}.json`,import.meta.url))))));
const pkg=await openPackage('https://package.invalid/',{mode:'development',contracts,fetcher:async url=>{
  try{return new Response(await readFile(join(base,url.pathname.slice(1))));}
  catch(error){if(error.code==='ENOENT')return new Response(null,{status:404});throw error;}
}});
console.log(JSON.stringify(await pkg.assetRequirements(chapter),null,2));
