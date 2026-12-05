import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,readFile,mkdir,writeFile,rm,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openPackage,validatePackage} from '../web/engine/content.js';
import {buildRelease} from '../tools/release.mjs';
import {verifyRelease} from '../tools/verify-release.mjs';
import {code,edit,fixture,io,pin,root} from './helpers.js';
import {webFixture} from './fixtures/web.js';

const contracts=await pin('1.10.0'),options=(files,language,requests)=>({...io(files,requests),contracts,language});
const cli=fileURLToPath(new URL('../tools/release.mjs',import.meta.url));
async function temp(t){
  const dir=await mkdtemp(join(tmpdir(),'gold-web-'));t.after(()=>rm(dir,{recursive:true,force:true}));return dir;
}
test('1.10 resolves page text in the active package language; web-only images are not staged for play',async()=>{
  const files=webFixture(),old=await pin('1.9.0'),g=JSON.parse(files.get('game.json'));
  assert.throws(()=>old.check('game',g),code('SCHEMA.INVALID'));
  const requests=[],pkg=await openPackage(root,options(files,'en-GB',requests));
  assert.equal(pkg.language,'en');assert.equal(pkg.webMetadata.tabTitle,'English tab');
  assert.equal(pkg.webMetadata.shareTitle,'Share EN');assert.equal(pkg.webMetadata.shareDescription,'Teaser EN');
  const {chapter}=await pkg.entry();await pkg.prepareScene(chapter,chapter.entryScene);
  assert.equal(requests.some(p=>/^(icons|cards)\//.test(p)),false);
  edit(files,'game.json',g=>{delete g.web.share.title;delete g.web.share.description;});
  const m=(await openPackage(root,options(files,'pl'))).webMetadata;
  assert.equal(m.tabTitle,'Tab <A> & "B"');assert.equal(m.shareTitle,'Titel & Test');assert.equal(m.shareDescription,'Kurz & knapp');
  edit(files,'game.json',g=>{delete g.web.tabTitle;});
  assert.equal((await openPackage(root,options(files,'en'))).webMetadata.tabTitle,'Title in English');
});
test('preflight locates invalid web fields, translations, references and missing web-only resources',async()=>{
  for(const [file,change,err,pointer] of [
    ['game.json',g=>{g.web.publicUrl='https://example.org/';},'SCHEMA.INVALID','/web'],
    ['game.json',g=>{g.web.share.extra=1;},'SCHEMA.INVALID','/web/share'],
    ['game.json',g=>{delete g.web.share.imageAlt;},'SCHEMA.INVALID','/web/share'],
    ['game.json',g=>{delete g.web.share.image;},'SCHEMA.INVALID','/web/share'],
    ['game.json',g=>{g.web.favicon='icons/pixel.png';},'SCHEMA.INVALID','/web/favicon'],
    ['game.json',g=>{g.web.appleTouchIcon='asset:missing';},'REF.MISSING','/web/appleTouchIcon'],
    ['game.json',g=>{g.web.share.imageAlt='missing.alt';},'LOCALE.MISSING','/web/share/imageAlt'],
    ['locales/de.json',t=>{t['web.tab']='Tab {count}';},'LOCALE.PARAMS','/web/tabTitle'],
    ['locales/de.json',t=>{t['web.share.alt']='  ';},'WEB.TEXT','/web/share/imageAlt'],
    ['assets.json',r=>{r['asset:card'].category='audio';},'ASSET.TYPE','/web/share/image']
  ]){
    const files=webFixture();edit(files,file,change);
    const [d]=(await validatePackage(root,options(files,'de'))).diagnostics;
    assert.equal(d?.code,err,file);assert.ok(d.pointer.startsWith(pointer),d.pointer);
  }
  const files=webFixture();files.delete('cards/de/pixel.png');
  const [d]=(await validatePackage(root,options(files,'de'))).diagnostics;
  assert.deepEqual([d.code,d.file,d.ref],['ASSET.REQUIRED','assets.json','asset:card']);
  const optional=webFixture();edit(optional,'manifest.json',m=>{m.locales.required=['de'];});
  edit(optional,'locales/en.json',t=>{delete t['web.tab'];});
  assert.equal((await openPackage(root,options(optional,'en'))).webMetadata.tabTitle,'Tab <A> & "B"');
});
test('the portable and public CLI exports hash the actual default-language HTML and keep all game links relative',async t=>{
  const dir=await temp(t),content=join(dir,'content'),files=webFixture();
  for(const [path,data] of files){const f=join(content,path);await mkdir(dirname(f),{recursive:true});await writeFile(f,data);}
  const template=await readFile(new URL('../web/index.html',import.meta.url),'utf8'),publicUrl='https://example.org/games/nested/';
  for(const portable of [true,false]){
    const out=join(dir,portable?'portable':'public'),args=portable?[]:['--public-url',publicUrl];
    await promisify(execFile)(process.execPath,[cli,content,out,...args]);
    const html=await readFile(join(out,'index.html'),'utf8'),r=JSON.parse(await readFile(join(out,'release.json')));
    assert.equal((await verifyRelease(out)).revision,'r1');
    assert.equal(r.sha256['index.html'],createHash('sha256').update(html).digest('hex'));
    assert.deepEqual(Object.keys(r.sha256).filter(p=>p.endsWith('.html')),['index.html']);
    assert.equal(r.publicUrl,portable?undefined:publicUrl);
    for(const tag of template.match(/<meta http-equiv="Content-Security-Policy"[^>]+>|<link rel="stylesheet"[^>]+>|<script type="module"[^>]+><\/script>/g))assert.ok(html.includes(tag));
    for(const snippet of ['<html lang="de">','<title>Tab &lt;A&gt; &amp; &quot;B&quot;</title>',
      'name="description" content="Kurz &amp; knapp"', 'rel="icon" href="./content/icons/de.png"',
      'rel="apple-touch-icon" href="./content/icons/touch.png"',
      'property="og:description" content="Text &lt;B&gt; &amp; &quot;C&quot; und &#39;D&#39;"',
      'name="twitter:title" content="Vorschau „A“ &amp; B"'])assert.ok(html.includes(snippet),snippet);
    assert.ok(!html.includes('release.invalid'));
    if(portable){
      assert.doesNotMatch(html,/https?:\/\/|rel="canonical"|property="og:url"|(?:og|twitter):image/);
      assert.match(html,/name="twitter:card" content="summary"/);
    }else{
      for(const snippet of [`rel="canonical" href="${publicUrl}"`,`property="og:url" content="${publicUrl}"`,
        `property="og:image" content="${publicUrl}content/cards/de/pixel.png"`,`name="twitter:image" content="${publicUrl}content/cards/de/pixel.png"`,
        'name="twitter:card" content="summary_large_image"','property="og:image:alt" content="Ein Pixel &amp; sein Hintergrund"'])
        assert.ok(html.includes(snippet),snippet);
    }
  }
});
test('the public URL is explicit, validated and joined as a game path rather than as an origin',async t=>{
  const dir=await temp(t),files=webFixture(),out=join(dir,'invalid');
  for(const value of ['','../game','//example.org/game/','file:///game/','https://user:pass@example.org/','https://example.org/?lang=en','https://example.org/#intro']){
    await assert.rejects(buildRelease(files,out,{publicUrl:value}),/publicUrl/);
  }
  await assert.rejects(access(out),{code:'ENOENT'});
  const folder='https://example.org/sub/game';
  for(const [id,publicUrl,canonical] of [['directory',folder,folder+'/'],['entry',folder+'/index.html',folder+'/index.html']]){
    const out=join(dir,id);await buildRelease(files,out,{publicUrl});
    const html=await readFile(join(out,'index.html'),'utf8');
    assert.ok(html.includes(`rel="canonical" href="${canonical}"`));
    assert.ok(html.includes(`property="og:image" content="${folder}/content/cards/de/pixel.png"`));
  }
});
test('legacy exports need no web block; a game title is reused and otherwise the neutral title remains',async t=>{
  const dir=await temp(t);
  for(const [version,title] of [['1.0.0','GoldDOS Engine'],['1.9.0','Scene A']]){
    const files=fixture(version);if(version==='1.9.0')edit(files,'game.json',g=>{g.title='scene.a';});
    const out=join(dir,version);await buildRelease(files,out);const raw=await readFile(join(out,'index.html'),'utf8');
    assert.ok(raw.includes(`<title>${title}</title>`));assert.ok(raw.includes(`property="og:title" content="${title}"`));
    assert.doesNotMatch(raw,/name="description"|rel="icon"|rel="canonical"|(?:og|twitter):image/);
    await verifyRelease(out);
  }
});
