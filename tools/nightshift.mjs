// Compose the Engine's examples at authoring time. No runtime fallback, cross-package URLs or client story.
import {readFile} from 'node:fs/promises';
import {readFixture} from './fixture-revisions.mjs';
const examples=new URL('../examples/nightshift/',import.meta.url), json=async name=>JSON.parse(await readFile(new URL(name,examples)));
const type=(type,params)=>({type:`core:${type}`,params});

export async function nightshift(revision='nightshift-4'){
  const version=['nightshift-1','nightshift-2','nightshift-3','nightshift-4'].indexOf(revision)+1;
  if(!version)throw Error('Unknown Night Shift revision.');
  const game=await json(version===4?'game.json':`game-${version}.json`),de=await json('de.json'),en=await json('en.json');
  const files=new Map(),assets={},defs={},caps={'core:add':1},docs=new Map();
  if(version>=3){
    // The sample's UI art, sheets, actions and views are data too. Only
    // declared resources enter the assembled package.
    const source=await readFixture(examples),part=await json('ui/package-part.json');
    const get=path=>{if(!source.has(path))throw Error(`Missing Night Shift resource: ${path}`);return source.get(path);};
    Object.assign(caps,part.requires.capabilities);
    if(game.hud.stylesheet)files.set(game.hud.stylesheet,get(version===3?'ui/theme-3.css':game.hud.stylesheet));
    for(const [id,row] of Object.entries(JSON.parse(get(part.assetRegistry)))){
      assets[id]=row;for(const {path} of row.variants)files.set(path,get(path));
    }
    for(const [id,path] of Object.entries(part.definitions))docs.set(id,JSON.parse(get(path)));
    Object.assign(de,await json('ui/de.json'));Object.assign(en,await json('ui/en.json'));
  }
  for(const name of ['lato-regular.woff2','OFL.txt'])files.set(`type/${name}`,await readFile(new URL(`type/${name}`,examples)));
  assets['asset:shift-font']={category:'font',production:{description:'Lato Regular, OFL 1.1; see type/OFL.txt.',status:'final',optional:true},
    variants:[{path:'type/lato-regular.woff2'}]};
  game.hud.fontAsset='asset:shift-font';
  for(const [dir,ns] of [['adventure','station'],['workshop','shop'],['probeauftrag','post'],['sternwarte','sky']]){
    const src=await readFixture(new URL(`../web/content-test/${dir}/`,import.meta.url)), get=f=>JSON.parse(src.get(f));
    const m=get('manifest.json'),locale=get(m.locales.files.de),registry=get(m.assetRegistry);
    Object.assign(caps,m.requires.capabilities);
    const names=new Map();
    for(const k of [...Object.keys(m.definitions),...Object.keys(registry)])names.set(k,k.replace(':',`:${ns}-`));
    for(const [k,v] of Object.entries(locale)){
      if(k.startsWith('engine.'))continue;
      names.set(k,`${ns}.${k}`);de[`${ns}.${k}`]=v;
    }
    // Rewrite exact registered IDs and localisation keys only. Instance IDs, flags and slots are chapter-owned.
    const rewrite=obj=>typeof obj==='string'?(names.get(obj)??obj):Array.isArray(obj)?obj.map(rewrite):
      obj&&typeof obj==='object'?Object.fromEntries(Object.entries(obj).map(([k,v])=>[k,rewrite(v)])):obj;
    for(const [ref,file] of Object.entries(m.definitions)){
      if(ref===m.entryGame)continue;
      const doc=rewrite(get(file)), id=names.get(ref);doc.id=id.split(':')[1];docs.set(id,doc);
    }
    for(const [ref,row] of Object.entries(registry)){
      assets[names.get(ref)]={...row,variants:row.variants.map(v=>{
        const path=`media/${ns}/${v.path}`;files.set(path,src.get(v.path));return {...v,path};
      })};
    }
  }
  const titles=['shift.station','shift.shop','shift.collection','shift.delivery','shift.sky'];
  for(const [i,ref] of game.chapters.entries()){
    const c=docs.get(ref);c.title=titles[i];c.completion??={mode:'explicit'};
    if(game.chapters[i+1])c.completion.nextChapter=game.chapters[i+1];
  }
  docs.get('chapter:station-passage').completion.rewards={duty:'shift.token'};
  docs.get('event:shop-show').presentationControl={skip:true};
  docs.get('animation:shop-wave').frames[1].marker='raised';
  docs.get('view:shop-prism').pages.front.controls[0].area=[.2,.35,.6,.6];
  docs.get('view:shop-console').pages.input.input={label:'shift.pulses',submit:'shift.check',otherwise:'retry',answers:[{value:'shift.two',next:'matched'}]};
  docs.get('chapter:shop-light').completion.rewards={clearance:'shift.light'};
  for(const [ref,text] of [['scene:station-entrance','shift.start'],['scene:shop-bench','shift.signal']]){
    const id=`intro-${ref.split(':')[1]}`,event=`event:${id}`;
    docs.set(event,{kind:'event',id,once:true,steps:[type('feedback',{text})]});docs.get(ref).onEnter={first:event};
  }
  const finish=docs.get('scene:station-platform').objects.find(o=>o.id==='finish');finish.label='shift.depart';
  finish.action=type('run-event',{event:'event:sign-off'});
  docs.set('item:duty-badge',{kind:'item',id:'duty-badge',name:'shift.token',description:'shift.badge',removable:false});
  docs.set('event:sign-off',{kind:'event',id:'sign-off',once:true,steps:[
    {...type('give',{slot:'badge'}),when:type('not',{condition:type('item',{slot:'badge'})})},
    type('add',{scope:'global',key:'entries',amount:1}),
    type('feedback',{text:'shift.log',args:{n:{scope:'global',key:'entries'}}}),type('complete-chapter',{})]});
  docs.set('game:nightshift',game);
  const put=(f,v)=>files.set(f,Buffer.from(JSON.stringify(v,null,2)+'\n'));
  for(const [ref,doc] of docs){const path=`definitions/${doc.kind}/${doc.id}.json`;defs[ref]=path;put(path,doc);}
  put('assets.json',assets);put('locales/de.json',de);put('locales/en.json',en);
  put('manifest.json',{packageId:'nightshift',packageVersion:`1.${version-1}.0`,revision,schemaSet:`1.${version+5}.0`,
    budgets:{assetBytes:262144,sceneBytes:1048576,objects:64},notices:['type/OFL.txt'],
    requires:{major:1,minMinor:version+5,capabilities:caps},entryGame:'game:nightshift',definitions:defs,assetRegistry:'assets.json',
    locales:{default:'de',files:{de:'locales/de.json',en:'locales/en.json'},required:['de','en']}});
  return files;
}
