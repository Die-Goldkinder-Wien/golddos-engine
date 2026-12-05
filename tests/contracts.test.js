import test from 'node:test';
import assert from 'node:assert/strict';
import { openPackage, validatePackage, packageURL } from '../web/engine/content.js';
import { root, io, fixture, code, edit, pin } from './helpers.js';
import {schemaSets} from '../web/contracts/validate.js';

test('release profile passes the unmodified fixture including its cyclic gameplay links', async () => {
  const report = await validatePackage(root, io(fixture()));
  assert.equal(report.status, 'passed', JSON.stringify(report)); assert.equal(report.revision, 'r1');
});
test('startup resolves only requested scope, deduplicates location/media, and leaves B deferred', async () => {
  const requests = [], pkg = await openPackage(root, io(fixture(), requests));
  const { chapter } = await pkg.entry();
  await Promise.all([pkg.prepareScene(chapter,'scene:a'),pkg.prepareScene(chapter,'scene:a')]);
  assert.equal(requests.includes('scenes/b.json'), false);
  for (const path of ['scenes/a.json','location.json','assets/switch.svg']) assert.equal(requests.filter(p => p === path).length, 1);
});
for (const [label, file, change, expected, referringFile = file] of [
  ['schema pin','manifest.json',m=>{m.schemaSet='2';},'COMPAT.SCHEMA'],
  ['API floor','manifest.json',m=>{m.requires.minMinor=2;},'COMPAT.API'],
  ['capability version','manifest.json',m=>{m.requires.capabilities['core:flag']=2;},'COMPAT.CAPABILITY'],
  ['undeclared action','manifest.json',m=>{delete m.requires.capabilities['core:flag'];},'CAPABILITY.UNDECLARED','scenes/a.json'],
  ['malformed required field','scenes/a.json',m=>{delete m.location;},'SCHEMA.INVALID'],
  ['unknown gameplay field','arm.json',m=>{m.extra=1;},'SCHEMA.INVALID'],
  ['duplicate instance ID','scenes/a.json',m=>{m.objects[1].id=m.objects[0].id;},'ID.DUPLICATE'],
  ['wrong parameter type','arm.json',m=>{m.effects[0].params.value='no';},'SCHEMA.INVALID'],
  ['unregistered target','scenes/a.json',m=>{m.location='location:unknown';},'REF.MISSING'],
  ['wrong target kind','scenes/a.json',m=>{m.location='chapter:one';},'REF.TYPE'],
  ['state scope','profiles/at-b.json',m=>{m.flags.unknown=true;},'STATE.UNKNOWN']
]) test(`reject ${label}`, async () => {
  const files = fixture(); edit(files,file,change);
  const report = await validatePackage(root, io(files));
  assert.equal(report.status, 'failed');
  const [d] = report.diagnostics;
  assert.equal(d.code, expected); assert.equal(d.file, referringFile); assert.equal(d.severity, 'error');
  if (label === 'unregistered target') assert.equal(d.pointer, '/location');
});
test('only package-relative file paths are accepted; requests refuse redirects', async () => {
  for (const path of ['../other','/root','https://outside.invalid/a','%2e%2e/a','a\\b','//other/a','a?b','a#b']) {
    assert.throws(() => packageURL(root,path), code('PATH.INVALID'));
  }
  const files = fixture();
  const { contracts, fetcher } = io(files);
  await openPackage(root,{ contracts, fetcher: (url, opts) => { assert.equal(opts.redirect,'error'); return fetcher(url); } });
});
test('duplicate JSON keys are rejected before normalisation, including escaped spellings', async () => {
  const files = fixture();
  files.set('manifest.json','{"rev\\u0069sion":"duplicate",'+String(files.get('manifest.json')).slice(1));
  const report = await validatePackage(root,io(files));
  assert.equal(report.diagnostics[0].code,'JSON.DUPLICATE_KEY');
  const clean = fixture(); edit(clean,'locales/en.json',t=>{t['scene.a']='Text { ["button.switch": "\\\\"] }';});
  assert.equal((await validatePackage(root,io(clean))).status,'passed');
});
for(const version of schemaSets)test(`installed contract ${version} can stage its declared entry`,async()=>{
  const pkg=await openPackage(root,{...io(fixture(version)),contracts:await pin(version)});
  const {chapter}=await pkg.entry();
  assert.equal((await pkg.prepareScene(chapter,chapter.entryScene)).scene.id,'a');
});
test('known unfinished resource is a development placeholder and a production blocker', async () => {
  const files = fixture(); files.delete('assets/switch.svg');
  const production = await validatePackage(root,io(files));
  assert.equal(production.diagnostics[0].code,'ASSET.REQUIRED');
  const pkg = await openPackage(root,{ ...io(files),mode:'development' });
  assert.deepEqual(await pkg.resolveAsset('asset:switch'), { id:'asset:switch',placeholder:true });
  await assert.rejects(pkg.resolveAsset('asset:undeclared'),code('REF.MISSING'));
  const prototype = await validatePackage(root,{ ...io(files),mode:'prototype' });
  assert.equal(prototype.status,'passed'); assert.equal(prototype.diagnostics[0].code,'ASSET.PLACEHOLDER');
  assert.equal(prototype.diagnostics[0].severity,'warning');
});
