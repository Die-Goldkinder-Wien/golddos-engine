import {createServer} from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {join,extname} from 'node:path';
import {tmpdir} from 'node:os';
import {buildRelease} from '../../tools/release.mjs';
import {edit} from '../fixtures/package.js';
import {uiFixture} from '../fixtures/ui.js';

// Use the real deployable entry under a URL prefix, served from the release inventory.
// Preview has its own immutable snapshots. Neither path reads a developer's content checkout.
export async function testHost(){
  const tmp=await mkdtemp(join(tmpdir(),'golddos-browser-')),site=join(tmp,'site'),r1=uiFixture();
  let server;
  const close=async()=>{
    if(server?.listening)await new Promise(ok=>{server.close(ok);server.closeAllConnections();});
    await rm(tmp,{recursive:true,force:true});
  };
  try{
    await buildRelease(r1,site);
    const {sha256}=JSON.parse(await readFile(join(site,'release.json')));
    const r2=new Map(r1);edit(r2,'manifest.json',m=>{m.revision='r2';});edit(r2,'locales/en.json',t=>{t['button.switch']='Revised label';});
    const r3=new Map(r2);edit(r3,'manifest.json',m=>{m.revision='r3';});edit(r3,'scenes/a.json',s=>{s.location='location:missing';});
    const snapshots=new Map([['r1',r1],['r2',r2],['r3',r3]]);
    const dev=new Set(['index.html','preview.js','bridge.js','contracts/preview-v1.json']);
    const mime={'.html':'text/html','.js':'text/javascript','.json':'application/json','.css':'text/css','.svg':'image/svg+xml'};
    let origin;
    server=createServer(async(req,res)=>{
      const path=new URL(req.url,'http://localhost').pathname,key=path.replace(/^\/suite\/(?:web|dev)\//,'')||'index.html';
      let data;
      try{
        if(path.startsWith('/suite/web/')&&Object.hasOwn(sha256,key))data=await readFile(join(site,key));
        if(path.startsWith('/suite/dev/')){
          if(dev.has(key))data=await readFile(new URL(`../../dev/${key}`,import.meta.url));
          if(key==='config.json')data=JSON.stringify({packageId:'test',schemaSet:'1.9.0',defaultRevision:'r1',allowedOrigins:[origin]});
          const snap=/^published\/([^/]+)\/(.+)$/.exec(key);if(snap)data=snapshots.get(snap[1])?.get(snap[2]);
        }
        res.writeHead(data===undefined?404:200,{'Content-Type':mime[extname(key)]??'application/octet-stream',
          'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(data);
      }catch{res.writeHead(500);res.end();}
    });
    await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
    origin=`http://127.0.0.1:${server.address().port}`;
    return {base:`${origin}/suite/`,close};
  }catch(error){await close();throw error;}
}
