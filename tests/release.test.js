import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm,writeFile,mkdir,appendFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {buildRelease} from '../tools/release.mjs';
import {verifyRelease} from '../tools/verify-release.mjs';
import {fixture} from './fixtures/package.js';

test('the deployable web root has a single HTML entry and only runtime directories',async()=>{
  const entries=await readdir(new URL('../web/',import.meta.url),{withFileTypes:true});
  // content/ may be a separate local checkout (or a link); never traverse it.
  const runtime=entries.filter(e=>e.name!=='content');
  assert.deepEqual(runtime.filter(e=>e.isFile()).map(e=>e.name),['index.html']);
  assert.deepEqual(runtime.filter(e=>e.isDirectory()).map(e=>e.name).sort(),['contracts','engine','vendor']);
  assert.equal(runtime.some(e=>e.isSymbolicLink()),false);
});
test('assembly copies only runtime and registered content and the verifier detects changed files',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'gold-release-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const src=join(dir,'input'),out=join(dir,'site'),files=fixture('1.9.0');
  for(const [key,value] of files){const f=join(src,key);await mkdir(dirname(f),{recursive:true});await writeFile(f,value);}
  await writeFile(join(src,'author-notes.txt'),'private');await buildRelease(src,out);
  const r=JSON.parse(await readFile(join(out,'release.json')));
  assert.equal(r.revision,'r1');assert.equal(r.languages.en.status,'passed');
  assert.deepEqual(Object.keys(r.sha256).filter(f=>f.endsWith('.html')),['index.html']);
  assert.deepEqual(Object.keys(r.sha256).filter(f=>f.startsWith('content/')).sort(),[...files.keys()].map(f=>'content/'+f).sort());
  assert.deepEqual((await readdir(out)).sort(),['content','contracts','engine','index.html','release.json','vendor']);
  assert.equal((await verifyRelease(out)).revision,'r1');
  await assert.rejects(buildRelease(src,out),/new directory/);
  await appendFile(join(out,'index.html'),' ');await assert.rejects(verifyRelease(out),/Integrity mismatch/);
});
