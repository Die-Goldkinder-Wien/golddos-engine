// Static release assembly; no fixtures, Studio, repository metadata or unregistered content in the output.
import {readFile,mkdir,writeFile,mkdtemp,rename,rm,lstat,realpath,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join,dirname,basename,resolve,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {compileContracts,schemaSets} from '../web/contracts/validate.js';
import {preflightPackage,packageURL} from '../web/engine/content.js';
import {parseDocument} from '../web/engine/json.js';
import {checkAsset} from '../web/engine/asset-check.js';
import {checkGlb} from '../web/engine/glb.js';

const web=fileURLToPath(new URL('../web/',import.meta.url)),base='https://release.invalid/content/';
const digest=b=>createHash('sha256').update(b).digest('hex');

// Only an explicit export option identifies a public release. The package
// reader's synthetic origin must never appear in the HTML.
function publicGameURL(value){
  if(value===undefined)return undefined;
  const invalid=()=>new Error('publicUrl must be an absolute HTTP(S) game URL without credentials, query or fragment.');
  if(typeof value!=='string'||!/^https?:\/\/[^/]/i.test(value)||/[\s\\?#]/u.test(value))throw invalid();
  let url;
  try{url=new URL(value);}catch{throw invalid();}
  if(url.username||url.password)throw invalid();
  if(!url.pathname.endsWith('/')&&!url.pathname.endsWith('/index.html'))url.pathname+='/';
  return url.href;
}

const entities={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
const html=value=>value.replace(/[&<>"']/g,c=>entities[c]);
const assetPath=path=>`./content/${path}`;

function renderReleaseIndex(template,m,publicUrl){
  const tags=[`<title>${html(m.tabTitle)}</title>`];
  const link=(rel,href)=>tags.push(`<link rel="${rel}" href="${html(href)}">`);
  const meta=(attr,key,value)=>{
    if(value!==undefined)tags.push(`<meta ${attr}="${key}" content="${html(value)}">`);
  };
  meta('name','description',m.description);
  if(m.favicon)link('icon',assetPath(m.favicon));
  if(m.appleTouchIcon)link('apple-touch-icon',assetPath(m.appleTouchIcon));
  if(publicUrl)link('canonical',publicUrl);
  const image=publicUrl&&m.shareImage?new URL(assetPath(m.shareImage),publicUrl).href:undefined;
  meta('property','og:type','website');
  meta('property','og:title',m.shareTitle);
  meta('property','og:description',m.shareDescription);
  meta('property','og:url',publicUrl);
  meta('name','twitter:card',image?'summary_large_image':'summary');
  meta('name','twitter:title',m.shareTitle);
  meta('name','twitter:description',m.shareDescription);
  if(image){
    meta('property','og:image',image);meta('property','og:image:alt',m.shareImageAlt);
    meta('name','twitter:image',image);meta('name','twitter:image:alt',m.shareImageAlt);
  }

  const start='<!-- gd:web:start -->',end='<!-- gd:web:end -->',i=template.indexOf(start),j=template.indexOf(end);
  if(i<0||j<i||i!==template.lastIndexOf(start)||j!==template.lastIndexOf(end)||!template.includes('<html lang="en">'))
    throw Error('Invalid web/index.html metadata template.');
  return template.slice(0,i).replace('<html lang="en">',()=>`<html lang="${html(m.language)}">`)+
    tags.join('\n')+template.slice(j+end.length);
}

async function fileReader(dir){
  const root=await realpath(dir);
  return async f=>{
    packageURL(base,f);const src=await realpath(join(root,f));
    if(!src.startsWith(root+sep))throw Error('Registered resource is outside the package.');
    return readFile(src);
  };
}
async function absent(out){
  try{await lstat(out);}catch(e){if(e.code==='ENOENT')return;}
  throw Error('Release destination must be a new directory.');
}
export async function buildRelease(source,destination,{publicUrl}={}){
  const publicHref=publicGameURL(publicUrl);
  const get=source instanceof Map?async f=>{if(!source.has(f)){const e=Error('Missing file');e.code='ENOENT';throw e;}return source.get(f);}:
    await fileReader(source);
  const manifest=parseDocument((await get('manifest.json')).toString(),{file:'manifest.json'});
  const version=manifest.schemaSet;if(!schemaSets.includes(version))throw Error('Unknown installed contract.');
  const contracts=compileContracts(...await Promise.all(['schema','catalogue'].map(async n=>JSON.parse(await readFile(join(web,'contracts',version,n+'.json'))))));
  const files=new Map(),reports={};
  let defaultWeb;
  async function fetcher(url){
    const f=url.href.slice(base.length);
    try {const b=await get(f);files.set(f,b);return new Response(b);}
    catch(e){if(e.code==='ENOENT')return new Response(null,{status:404});throw e;}
  }
  contracts.check('manifest',manifest,{file:'manifest.json'});
  for(const language of Object.keys(manifest.locales.files)){
    const {report,publication}=await preflightPackage(base,{fetcher,language,contracts});reports[language]=report;
    if(report.status!=='passed')throw Error(`Package preflight (${language}): ${JSON.stringify(report.diagnostics)}`);
    if(language===manifest.locales.default)defaultWeb=publication;
  }
  // Include all declared existing variants, even those not chosen on this builder.
  const registry=parseDocument(files.get(manifest.assetRegistry).toString(),{file:manifest.assetRegistry});
  for(const f of manifest.notices??[]){packageURL(base,f);files.set(f,await get(f));}
  for(const [id,a] of Object.entries(registry))for(const v of a.variants){
    packageURL(base,v.path);
    try{
      const b=files.get(v.path)??await get(v.path), where={file:v.path,ref:id},blob=new Blob([b]);
      if(contracts.catalogue.engineApi.minor>=6)await checkAsset(blob,v.path,a.category,where,manifest.budgets?.assetBytes);
      if(a.category==='model')checkGlb(await blob.arrayBuffer(),where);
      files.set(v.path,b);
    }
    catch(e){if(e.code!=='ENOENT'||!a.production?.optional)throw Error(`Unresolved variant ${id}: ${v.path}`);}
  }
  const out=resolve(destination);await absent(out);
  await mkdir(dirname(out),{recursive:true});const stage=await mkdtemp(join(dirname(out),`.${basename(out)}-`)),hashes={};
  async function write(name,b){
    const f=join(stage,name);await mkdir(dirname(f),{recursive:true});await writeFile(f,b);hashes[name]=digest(b);
  }
  async function copyTree(dir){
    for(const entry of await readdir(join(web,dir),{withFileTypes:true})){
      if(entry.name.startsWith('.'))continue;
      const f=join(dir,entry.name);if(entry.isDirectory())await copyTree(f);else if(entry.isFile())await write(f,await readFile(join(web,f)));
    }
  }
  try{
    await copyTree('engine');await copyTree(`contracts/${version}`);
    await write('index.html',renderReleaseIndex(await readFile(join(web,'index.html'),'utf8'),defaultWeb,publicHref));
    for(const path of ['contracts/validate.js','vendor/README.md','vendor/SHA256SUMS'])await write(path,await readFile(join(web,path)));
    for(const line of (await readFile(join(web,'vendor/SHA256SUMS'),'utf8')).trim().split('\n')){
      const [,hash,f]=/^([0-9a-f]{64}) {2}(.+)$/.exec(line);packageURL(base,f);
      const b=await readFile(join(web,'vendor',f));if(digest(b)!==hash)throw Error(`Vendor integrity mismatch: ${f}`);await write('vendor/'+f,b);
    }
    for(const [f,b] of files){packageURL(base,f);await write('content/'+f,b);}
    let sourceRevision=null;try{sourceRevision=(await promisify(execFile)('git',['rev-parse','--verify','HEAD'],{cwd:web})).stdout.trim();}catch{/* Exported source may have no .git. Runtime hashes remain exact. */}
    const release={format:1,packageId:manifest.packageId,revision:manifest.revision,schemaSet:version,engineApi:contracts.catalogue.engineApi,sourceRevision,
      ...(publicHref&&{publicUrl:publicHref}),
      engineDigest:digest(JSON.stringify(Object.entries(hashes).filter(([f])=>f.startsWith('engine/')).sort())),languages:reports,sha256:hashes};
    await writeFile(join(stage,'release.json'),JSON.stringify(release,null,2)+'\n');
    await absent(out);await rename(stage,out);return {out,revision:manifest.revision,files:Object.keys(hashes).length};
  }catch(error){await rm(stage,{recursive:true,force:true});throw error;}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [src,out,...extra]=process.argv.slice(2);
  if(!src||src.startsWith('-')||!out||out.startsWith('-')||(extra.length&&!(extra.length===2&&extra[0]==='--public-url')))
    throw Error('Usage: node tools/release.mjs CONTENT_DIRECTORY NEW_OUTPUT_DIRECTORY [--public-url GAME_URL]');
  console.log(await buildRelease(src,out,{publicUrl:extra[1]}));
}
