import { loadContracts } from '../contracts/validate.js';
import { EngineError, requireThat, diagnostic, ptr } from './diagnostics.js';
import { parseDocument } from './json.js';
import { calls, checkDialogue } from './story-content.js';
import { checkGlb } from './glb.js';
import { collectRequirements } from './asset-requirements.js';
import { inventoryRules } from './inventory.js';
import {checkVariables,validValue} from './variables.js';
import {checkParams,formatText,textParams} from './text.js';
import {checkAsset} from './asset-check.js';
import {checkGui} from './gui-content.js';
import {webMetadata,webPublication} from './web-metadata.js';

const PATH = /^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/;
const kinds = ['game', 'chapter', 'scene', 'profile', 'location', 'event'];
const profiles = ['production', 'prototype', 'development'];
const own = (map, key) => Object.hasOwn(map, key);
function freezeJSON(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freezeJSON);
    Object.freeze(value);
  }
  return value;
}

export function packageURL(root, relative) {
  requireThat(typeof relative === 'string' && PATH.test(relative), 'PATH.INVALID', 'Expected a path inside the content root.');
  return new URL(relative, root);
}

export async function openPackage(root, options = {}) {
  const base = new URL(root, globalThis.document?.baseURI);
  requireThat(/^https?:$/.test(base.protocol) && base.pathname.endsWith('/') && !base.search && !base.hash,
    'PATH.ROOT', 'Content root must be an HTTP directory URL ending in /.');
  const mode = options.mode ?? 'production';
  requireThat(profiles.includes(mode), 'VALIDATION.PROFILE', 'Unknown validation profile.');
  const fetcher = options.fetcher ?? fetch;
  const metrics={requests:0,bytes:0,assetResolutions:0};
  let manifest;
  const where = (file, ref, pointer = '') => ({
    ...(manifest && { packageId: manifest.packageId, revision: manifest.revision }), file, ...(ref && { ref }), pointer
  });
  async function read(file, format='json') {
    let response;
    metrics.requests++;
    try { response = await fetcher(packageURL(base, file), { redirect: 'error', credentials: 'same-origin' }); }
    catch { throw new EngineError('LOAD.UNAVAILABLE', 'Resource could not be fetched.', where(file)); }
    requireThat(response.ok, 'LOAD.UNAVAILABLE', `Resource returned HTTP ${response.status}.`, where(file));
    let data;
    try { data = format==='blob' ? await response.blob() : await response.text(); }
    catch { throw new EngineError('LOAD.INVALID', 'Unreadable resource.', where(file)); }
    metrics.bytes+=format==='blob'?data.size:new TextEncoder().encode(data).length;
    return format==='json'?parseDocument(data,where(file)):data;
  }
  manifest = freezeJSON(await read('manifest.json'));
  const contracts = options.contracts ?? await loadContracts(manifest?.schemaSet ?? '', where('manifest.json', null, '/schemaSet'));
  contracts.check('manifest', manifest, where('manifest.json'));
  contracts.compatible(manifest, where('manifest.json'));
  requireThat(options.expectedRevision === undefined || manifest.revision === options.expectedRevision,
    'REVISION.MISMATCH', 'The published manifest does not identify the requested revision.', where('manifest.json', null, '/revision'));
  const { definitions, locales } = manifest;
  const at = (ref, pointer = '') => where(definitions[ref], ref, pointer);
  function reference(ref, expected, source) {
    requireThat(ref.split(':')[0] === expected, 'REF.TYPE', `Expected ${expected}, found ${ref}.`, source);
    requireThat(own(definitions, ref), 'REF.MISSING', `Unknown ${ref}.`, source);
  }
  const minor=contracts.catalogue.engineApi.minor;
  for (const ref of Object.keys(definitions)) {
    const allowed=[...kinds,...(minor>=1?['speaker','dialogue']:[]),...(minor>=3?['animation','view']:[]),
      ...(minor>=5?['entity','item','puzzle']:[])];
    requireThat(allowed.includes(ref.split(':')[0]), 'SCHEMA.KIND', `Unsupported definition ${ref}.`, where('manifest.json', null, `/definitions/${ptr(ref)}`));
  }
  reference(manifest.entryGame, 'game', where('manifest.json', null, '/entryGame'));
  const registry = await read(manifest.assetRegistry);
  const warnings = new Map();
  contracts.check('assets', registry, where(manifest.assetRegistry));
  for (const tag of [...Object.keys(locales.files), locales.default]) {
    let valid = false;
    try { valid = Intl.getCanonicalLocales(tag)[0] === tag; } catch { /* diagnostic below */ }
    requireThat(valid, 'LOCALE.TAG', `Expected a canonical BCP 47 tag: ${tag}.`, where('manifest.json', null, '/locales'));
  }
  requireThat(own(locales.files, locales.default), 'LOCALE.DEFAULT', 'Default language has no resource.', where('manifest.json', null, '/locales/default'));
  for(const [i,t] of (locales.required??[]).entries())requireThat(own(locales.files,t),'LOCALE.REQUIRED','Required language has no resource.',where('manifest.json',null,`/locales/required/${i}`));
  const language = own(locales.files, options.language ?? '') ? options.language :
    minor>=6 && own(locales.files,options.language?.split('-')[0]??'')?options.language.split('-')[0]:locales.default;
  const strings = new Map();
  for (const tag of new Set([language, locales.default])) {
    const table = await read(locales.files[tag]);
    contracts.check('strings', table, where(locales.files[tag]));
    strings.set(tag, table);
  }
  if(minor>=6 && language!==locales.default){
    const src=strings.get(locales.default);
    for(const k of Object.keys(src))if(!own(strings.get(language),k)){
      const location=where(locales.files[language],null,`/${k}`);
      requireThat(mode!=='production'||!locales.required?.includes(language),'LOCALE.REQUIRED','Mandatory translation missing.',location);
      warnings.set(`locale/${k}`,{code:'LOCALE.FALLBACK',category:'locale',severity:'warning',message:`Using ${locales.default} for ${k}.`,...location});
    }
    for(const [k,v] of Object.entries(strings.get(language)))if(own(src,k)){
      const a=textParams(v),b=textParams(src[k]);
      requireThat(a.size===b.size&&[...a].every(x=>b.has(x)),'LOCALE.PARAMS','Translation uses different parameters from the default.',where(locales.files[language],null,`/${k}`));
    }
  }
  function message(key){
    for(const [tag,table] of strings)if(own(table,key))return {tag,value:table[key]};
  }
  function lookupText(key){return message(key)?.value;}
  function text(key, source, args={}, formats={}) {
    const msg=message(key);
    if(msg)return minor>=6?formatText(msg.value,args,msg.tag,source,formats):msg.value;
    throw new EngineError('LOCALE.MISSING', `Missing text key ${key}.`, source);
  }
  text('engine.completed', where(locales.files[locales.default], undefined, '/engine.completed'));
  function assetRef(ref, source, category='image') {
    requireThat(own(registry, ref), 'REF.MISSING', `Unknown asset ${ref}.`, source);
    requireThat(!category || registry[ref].category===category,'ASSET.TYPE',`Expected ${category} asset for ${ref}.`,source);
  }
  const assets = new Map();
  async function resolveAsset(ref, source) {
    assetRef(ref, source, null);
    if (!assets.has(ref)) assets.set(ref, (async () => {
      const { variants, category, production } = registry[ref], extra=category==='image'?{}:{category};
      const loc=where(manifest.assetRegistry,ref,`/${ptr(ref)}/production`);
      requireThat(!production?.optional || category!=='image','ASSET.MANDATORY','A primary or alternative image cannot be optional.',loc);
      if(mode==='production' && production?.status && production.status!=='final'){
        if(production.optional)return {id:ref,category,unavailable:true};
        throw new EngineError('ASSET.UNFINISHED','Mandatory asset is not marked final.',loc);
      }
      for (const tag of new Set([language, locales.default, undefined])) {
        for (const v of variants.filter(v => v.language === tag)) {
          try {
              const blob=await read(v.path,'blob');
             if(minor>=6)await checkAsset(blob,v.path,category,where(v.path,ref),manifest.budgets?.assetBytes);
             metrics.assetResolutions++;
            if (category==='model') checkGlb(await blob.arrayBuffer(),where(v.path,ref));
            return { id: ref, path: v.path, blob, placeholder: false, ...extra };
          }
          catch (error) { if (error.diagnostic?.code !== 'LOAD.UNAVAILABLE') throw error; }
        }
      }
      if (mode !== 'production') {
        warnings.set(ref, { code: 'ASSET.PLACEHOLDER', category: 'asset', severity: 'warning',
          message: `Using a development placeholder for ${ref}.`, ...where(manifest.assetRegistry, ref, `/${ptr(ref)}/variants`) });
        return { id: ref, placeholder: true, ...extra };
      }
      if(production?.optional)return {id:ref,category,unavailable:true};
      throw new EngineError('ASSET.REQUIRED', `No usable production ${category} for ${ref}.`, where(manifest.assetRegistry, ref, `/${ptr(ref)}/variants`));
    })().catch(error => { assets.delete(ref); throw error; }));
    return assets.get(ref);
  }
  const loaded = new Map();
  let entryWeb;
  const inventories=new Map();
  function checkCall(call, role, source) {
    contracts.checkCall(call, role, source);
    requireThat(own(manifest.requires.capabilities, call.type), 'CAPABILITY.UNDECLARED', `Declare ${call.type} in the manifest.`, source);
  }
  function links(doc, ref) {
    const link = (target, kind, p) => reference(target, kind, at(ref, p));
    if (doc.kind === 'game' || doc.kind === 'chapter') {
      if(doc.kind==='game'){
        const fields={at:p=>at(ref,p),text,link,image:assetRef};
        checkGui(doc,fields);
        const metadata=webMetadata(doc,fields);
        if(ref===manifest.entryGame)entryWeb=metadata;
      }else if(doc.title)text(doc.title,at(ref,'/title'));
      if(doc.hud?.fontAsset)assetRef(doc.hud.fontAsset,at(ref,'/hud/fontAsset'),'font');
      for(const [id,item] of Object.entries(doc.sharedItems??{}))link(item,'item',`/sharedItems/${id}`);
      checkVariables(doc.variables,k=>at(ref,`/variables/${k}`));
      if(doc.saves){
        for(const [k,label] of Object.entries(doc.saves.slots))text(label,at(ref,`/saves/slots/${k}`));
        if(doc.saves.auto)requireThat(own(doc.saves.slots,doc.saves.auto),'SAVE.SLOT','Unknown autosave slot.',at(ref,'/saves/auto'));
      }
      if(doc.kind==='chapter'){
        for(const [id,item] of Object.entries(doc.inventory?.slots??{}))link(item,'item',`/inventory/slots/${id}`);
        if(doc.inventory){
          const inv=doc.inventory;requireThat(own(inv.owners,inv.player),'ITEM.OWNER','Unknown player inventory owner.',at(ref,'/inventory/player'));
          for(const [i,r] of (inv.recipes??[]).entries()){
            for(const k of ['a','b'])requireThat(own(inv.slots,r[k]),'ITEM.SLOT','Unknown ingredient slot.',at(ref,`/inventory/recipes/${i}/${k}`));
            text(r.label,at(ref,`/inventory/recipes/${i}/label`));
          }
        }
        (doc.puzzles??[]).forEach((p,i)=>link(p,'puzzle',`/puzzles/${i}`));
        for(const [id,goal] of Object.entries(doc.objectives??{})) text(goal.label,at(ref,`/objectives/${id}/label`));
        for(const [id,key] of Object.entries(doc.completion?.rewards??{})) text(key,at(ref,`/completion/rewards/${id}`));
        if(doc.completion?.nextChapter) link(doc.completion.nextChapter,'chapter','/completion/nextChapter');
        if(doc.completion?.mode==='automatic') requireThat(doc.completion.when || Object.values(doc.objectives??{}).some(g=>!g.optional),
          'CHAPTER.EMPTY_COMPLETION','Automatic completion needs a required objective or condition.',at(ref,'/completion'));
      }
      const lists = doc.kind === 'game' ? [['chapters','chapter','entryChapter']] :
        [['scenes','scene','entryScene'], ['profiles','profile','entryProfile']];
      for (const [key, kind, entry] of lists) {
        doc[key].forEach((value, i) => link(value, kind, `/${key}/${i}`));
        requireThat(doc[key].includes(doc[entry]), 'REF.MEMBERSHIP', `Entry must belong to ${key}.`, at(ref, `/${entry}`));
      }
    } else if (doc.kind === 'profile') {
      link(doc.chapter, 'chapter', '/chapter'); link(doc.scene, 'scene', '/scene');
    } else if (doc.kind === 'location') {
      assetRef(doc.background, at(ref, '/background'));
      const ids = new Set();
      (doc.layers ?? []).forEach((layer, i) => {
        requireThat(!ids.has(layer.id), 'ID.DUPLICATE', 'Duplicate layer ID.', at(ref, `/layers/${i}/id`));
        ids.add(layer.id); assetRef(layer.asset, at(ref, `/layers/${i}/asset`));
        if (layer.animation) link(layer.animation,'animation',`/layers/${i}/animation`);
      });
    } else if (doc.kind === 'scene') {
      link(doc.location, 'location', '/location');
      if(doc.walker)assetRef(doc.walker.asset,at(ref,'/walker/asset'));
      text(doc.title, at(ref, '/title'));
      const ids = new Set();
      doc.objects.forEach((obj, i) => {
        const path = `/objects/${i}`;
        requireThat(!ids.has(obj.id), 'ID.DUPLICATE', `Duplicate instance ${obj.id}.`, at(ref, `${path}/id`));
        ids.add(obj.id);
        assetRef(obj.asset, at(ref, `${path}/asset`)); text(obj.label, at(ref, `${path}/label`));
        if(obj.unavailable)text(obj.unavailable,at(ref,`${path}/unavailable`));
        for(const [id,v] of Object.entries(obj.verbs??{}))text(v.label,at(ref,`${path}/verbs/${id}/label`));
        if (obj.model) assetRef(obj.model.asset,at(ref,`${path}/model/asset`),'model');
        if (obj.sprite) {
          requireThat(!obj.model,'RENDER.CONFLICT','Choose either a sprite or a model for an instance.',at(ref,path));
          for (const [state,id] of Object.entries(obj.sprite.states)) link(id,'animation',`${path}/sprite/states/${state}`);
          for (const k of ['initial','speaking']) if (obj.sprite[k]) requireThat(own(obj.sprite.states,obj.sprite[k]),
            'SPRITE.STATE','Animation state is not declared.',at(ref,`${path}/sprite/${k}`));
          if (obj.sprite.speaker) link(obj.sprite.speaker,'speaker',`${path}/sprite/speaker`);
        }
      });
      if(doc.defaultEntry)requireThat(own(doc.entries??{},doc.defaultEntry),'ENTRY.POINT','Unknown default scene entry.',at(ref,'/defaultEntry'));
      for(const [key,def] of Object.entries(doc.entries??{}))for(const id of Object.keys(def.positions??{})){
        requireThat(ids.has(id),'ENTRY.TARGET','Unknown positioned scene instance.',at(ref,`/entries/${key}/positions/${id}`));
      }
      for(const field of ['onEnter','onObjective']) for(const [key,event] of Object.entries(doc[field]??{})) link(event,'event',`/${field}/${key}`);
    } else if (doc.kind==='animation') {
      doc.frames.forEach((f,i)=>{
        assetRef(f.asset,at(ref,`/frames/${i}/asset`));
        (f.parts??[]).forEach((part,j)=>assetRef(part.asset,at(ref,`/frames/${i}/parts/${j}/asset`)));
      });
    } else if (doc.kind==='view') {
      requireThat(own(doc.pages,doc.entry),'REF.MISSING','Unknown view entry page.',at(ref,'/entry'));
      for(const [i,e] of (doc.entries??[]).entries())requireThat(own(doc.pages,e.to),'REF.MISSING','Unknown conditional view entry.',at(ref,`/entries/${i}/to`));
      text(doc.title,at(ref,'/title'));
      for (const [id,page] of Object.entries(doc.pages)) {
        const path=`/pages/${id}`, ids=new Set();
        text(page.text,at(ref,`${path}/text`));
        if(page.image)assetRef(page.image,at(ref,`${path}/image`));
        if(page.model)assetRef(page.model.asset,at(ref,`${path}/model/asset`),'model');
        if(page.input){
          const v=page.input,answers=new Set();for(const k of ['label','submit'])text(v[k],at(ref,`${path}/input/${k}`));
          requireThat(own(doc.pages,v.otherwise),'REF.MISSING','Unknown form retry page.',at(ref,`${path}/input/otherwise`));
          v.answers.forEach((a,i)=>{
            const value=text(a.value,at(ref,`${path}/input/answers/${i}/value`)).normalize('NFC').trim().toLocaleLowerCase(language);
            requireThat(value.length>0&&value.length<=128&&!answers.has(value),'VIEW.ANSWER','Form answers must be distinct and non-empty.',at(ref,`${path}/input/answers/${i}/value`));
            answers.add(value);requireThat(own(doc.pages,a.next),'REF.MISSING','Unknown form outcome page.',at(ref,`${path}/input/answers/${i}/next`));
          });
        }
        (page.controls ?? []).forEach((c,i)=>{
          const p=`${path}/controls/${i}`;
          requireThat(!ids.has(c.id),'ID.DUPLICATE','Duplicate view control.',at(ref,`${p}/id`));ids.add(c.id);
           text(c.label,at(ref,`${p}/label`));
           if(c.area){
             const [x,y,w,h]=c.area;
             requireThat(page.image&&w>0&&h>0&&x+w<=1&&y+h<=1,'VIEW.AREA','Inspection point must lie in normalised image bounds.',at(ref,`${p}/area`));
           }
          if(c.next)requireThat(own(doc.pages,c.next),'REF.MISSING','Unknown destination page.',at(ref,`${p}/next`));
        });
      }
    } else if(doc.kind==='item'){
      for(const k of ['name','description'])text(doc[k],at(ref,`/${k}`));
    } else if(doc.kind==='puzzle'){
      for(const k of ['title','incomplete'])text(doc[k],at(ref,`/${k}`));
      for(const [i,h] of (doc.hints??[]).entries())text(h.text,at(ref,`/hints/${i}/text`));
    } else if(doc.kind==='entity'){
      const t=doc.template;assetRef(t.asset,at(ref,'/template/asset'));text(t.label,at(ref,'/template/label'));
      for(const [id,v] of Object.entries(t.verbs??{}))text(v.label,at(ref,`/template/verbs/${id}/label`));
    } else if (doc.kind === 'speaker') text(doc.name, at(ref, '/name'));
    else if (doc.kind === 'dialogue') {
      checkDialogue(doc, p => at(ref, p), link, text);
      for (const key of ['engine.next','engine.cancel']) text(key, at(ref));
    }
    for (const [call, role, path] of calls(doc)) {
      checkCall(call, role, at(ref, path));
      for (const field of ['event', 'scene', 'dialogue','view','puzzle']) if (own(call.params, field)) {
        link(call.params[field], field, `${path}/params/${field}`);
      }
      if (call.type === 'core:feedback') {
        const source=at(ref,`${path}/params/text`), msg=lookupText(call.params.text);
        requireThat(msg!==undefined,'LOCALE.MISSING','Missing feedback text.',source);
        if(minor>=6)checkParams(msg,call.params.args??{},source);
      }
      if (call.type === 'core:sound') assetRef(call.params.asset,at(ref,`${path}/params/asset`),'audio');
      if(call.type==='core:together'){
        const channels=new Set();
        call.params.actions.forEach((cue,i)=>{
          const channel=cue.type+(['core:effect','core:animate'].includes(cue.type)?`/${cue.params.target}`:'');
          requireThat(!channels.has(channel),'SEQUENCE.CONFLICT','Parallel cues must own independent channels.',at(ref,`${path}/params/actions/${i}`));
          channels.add(channel);
        });
      }
    }
  }
  async function definition(ref) {
    requireThat(own(definitions, ref), 'REF.MISSING', `Unknown ${ref}.`, where('manifest.json', null, '/definitions'));
    if (!loaded.has(ref)) loaded.set(ref, (async () => {
      let doc = await read(definitions[ref]);const kind=ref.split(':')[0];
      contracts.check(kind, doc, at(ref));
      requireThat(`${doc.kind}:${doc.id}` === ref, 'ID.MISMATCH', 'Definition identity differs from its manifest key.', at(ref, '/id'));
      if(kind==='scene' && doc.objects.some(o=>o.entity)){
        doc={...doc,objects:await Promise.all(doc.objects.map(async(o,i)=>{
          if(!o.entity)return o;
          reference(o.entity,'entity',at(ref,`/objects/${i}/entity`));
          const {template}=await definition(o.entity);return {...template,...o};
        }))};
      }
      links(doc, ref);
      return freezeJSON(doc);
    })().catch(error => { loaded.delete(ref); throw error; }));
    return loaded.get(ref);
  }
  const game = await definition(manifest.entryGame);
  const stylesheet=game.hud?.stylesheet;
  const skin=stylesheet?await (await import('./theme-css.js')).compileTheme(
    await read(stylesheet,'text'),where(stylesheet,manifest.entryGame,'/hud/stylesheet'),assetRef):null;
  const guiImages=[...new Set([...(skin?.images??[]),...Object.values(game.hud?.buttons??{}).map(b=>b.icon).filter(Boolean)])];
  const flag = (chapter, key, source) => requireThat(own(chapter.flags, key), 'STATE.UNKNOWN', `Undeclared chapter flag ${key}.`, source);
  const goal = (chapter,id,source) => requireThat(own(chapter.objectives??{},id),'OBJECTIVE.UNKNOWN',`Unknown objective ${id}.`,source);
  function stateRefs(chapter,scene,call,source) {
    function variable(p,suffix){
      const defs=(p.scope==='global'?game:chapter).variables??{};
      requireThat(own(defs,p.key),'STATE.UNKNOWN','Unknown scoped variable.',source(`${suffix}/key`));
      return defs[p.key];
    }
    if(['core:value','core:write','core:add','core:reset-value'].includes(call.type)){
      const d=variable(call.params,''),p=call.params;
      if(call.type==='core:write')validValue(d,p.value,source('/value'));
      if(call.type==='core:value')requireThat(typeof p.value===typeof d.initial,'STATE.TYPE','Incompatible comparison.',source('/value'));
      if(call.type==='core:add'||['gte','lte'].includes(p.op))requireThat(typeof d.initial==='number','STATE.TYPE','Expected an integer variable.',source('/key'));
    }
    for(const [k,p] of Object.entries(call.params.args??{})){
      const d=variable(p,`/args/${k}`),msg=lookupText(call.params.text);
      if(typeof msg==='object'&&msg.count===k)requireThat(typeof d.initial==='number','LOCALE.PARAMS','Plural selector must refer to an integer.',source(`/args/${k}`));
      if(p.format)requireThat(typeof d.initial==='number','LOCALE.PARAMS','Date and time substitutions need an epoch in milliseconds.',source(`/args/${k}`));
    }
    if(['core:flag','core:set-flag'].includes(call.type))flag(chapter,call.params.key,source('/key'));
    if(['core:local','core:set-local'].includes(call.type))requireThat(scene && own(scene.locals??{},call.params.key),'SCENE.LOCAL','Undeclared scene-local flag.',source('/key'));
    if(['core:objective','core:achieve'].includes(call.type))goal(chapter,call.params.objective,source('/objective'));
    if(['core:item','core:give','core:take','core:transfer','core:item-state'].includes(call.type)){
      const inv=inventories.get(chapter.id);
      requireThat(inv,'ITEM.SLOT','This chapter does not declare inventory slots.',source('/slot'));
      inv.rules.check(call.params,source(''));
      if(own(chapter.sharedItems??{},call.params.slot))requireThat(call.type!=='core:transfer'&&
        (!call.params.owner||call.params.owner===chapter.inventory.player),'ITEM.SCOPE','A shared slot belongs to the player.',source('/slot'));
    }
    if(call.params.puzzle)requireThat(chapter.puzzles?.includes(call.params.puzzle),'REF.MEMBERSHIP','Puzzle is not in this chapter.',source('/puzzle'));
  }
  function entrance(scene,id,source){if(id)requireThat(own(scene.entries??{},id),'ENTRY.POINT',`Unknown scene entry ${id}.`,source);}
  const puzzleChecks=new Set();
  async function checkPuzzleGraph(chapter,ref){
    if(!chapter.puzzles||puzzleChecks.has(ref))return;
    const docs=await Promise.all(chapter.puzzles.map(id=>definition(id))),ready=new Set();
    // Conservative reachability: unknown gameplay inputs may be true; only report provably closed positive cycles.
    const possible=c=>c.type==='core:solved'?ready.has(c.params.puzzle):c.type==='core:all'?c.params.conditions.every(possible):
      c.type==='core:any'?c.params.conditions.some(possible):true;
    for(let n=-1;n!==ready.size;){
      n=ready.size;for(const p of docs)if(possible(p.when))ready.add(`puzzle:${p.id}`);
    }
    for(const p of docs)if(!ready.has(`puzzle:${p.id}`)){
      for(const [call,,path] of calls(p))if(call.params.puzzle)requireThat(chapter.puzzles.includes(call.params.puzzle),'REF.MEMBERSHIP','Puzzle is not in this chapter.',at(`puzzle:${p.id}`,`${path}/params/puzzle`));
      throw new EngineError('PUZZLE.CYCLE','A prerequisite cycle has no reachable starting puzzle.',at(`puzzle:${p.id}`,'/when'));
    }
    puzzleChecks.add(ref);
  }
  async function entry(chapterRef = game.entryChapter, profileRef, selectedScene) {
    requireThat(game.chapters.includes(chapterRef), 'ENTRY.CHAPTER', 'Chapter is not registered by the game.');
    let chapter = await definition(chapterRef);
    for(const [id,b] of Object.entries(game.hud?.buttons??{}))if(b.chapter===chapterRef&&b.scene)
      requireThat(chapter.scenes.includes(b.scene),'REF.MEMBERSHIP','Button scene is not in its chapter.',at(manifest.entryGame,`/hud/buttons/${id}/scene`));
    if(game.sharedItems){
      const inv=chapter.inventory??{slots:{},owners:{player:{}},player:'player'};
      for(const id of Object.keys(game.sharedItems))requireThat(!own(inv.slots,id),'ITEM.SCOPE','Chapter and global slot IDs must be distinct.',at(chapterRef,`/inventory/slots/${id}`));
      // Private prototype chapter record; the shared definitions and registry remain immutable.
      chapter=freezeJSON({...chapter,sharedItems:game.sharedItems,inventory:{...inv,slots:{...inv.slots,...game.sharedItems}}});
    }
    if(chapter.inventory && !inventories.has(chapter.id)){
      const items=new Map(await Promise.all([...new Set(Object.values(chapter.inventory.slots))].map(async ref=>[ref,await definition(ref)])));
      inventories.set(chapter.id,{items,rules:inventoryRules(chapter.inventory,items)});
    }
    const inv=inventories.get(chapter.id);
    await checkPuzzleGraph(chapter,chapterRef);
    if(chapter.completion?.nextChapter)requireThat(game.chapters.includes(chapter.completion.nextChapter),'REF.MEMBERSHIP','Next chapter is not registered by the game.',at(chapterRef,'/completion/nextChapter'));
    for(const [call,,p] of calls(chapter))if(p.startsWith('/completion/'))stateRefs(chapter,null,call,s=>at(chapterRef,`${p}/params${s}`));
    profileRef ??= chapter.entryProfile;
    requireThat(chapter.profiles.includes(profileRef), 'ENTRY.PROFILE', 'Profile is not registered by the chapter.', at(chapterRef, '/profiles'));
    const profile = await definition(profileRef);
    requireThat(profile.chapter === chapterRef && chapter.scenes.includes(profile.scene) &&
      (!selectedScene || selectedScene === profile.scene) && (profileRef !== chapter.entryProfile || profile.scene === chapter.entryScene),
      'ENTRY.CONTEXT', 'Profile does not initialise the requested scene/chapter.', at(profileRef, '/scene'));
    Object.keys(profile.flags).forEach(key => flag(chapter, key, at(profileRef, `/flags/${ptr(key)}`)));
    (profile.suppliedObjectives??[]).forEach((id,i)=>goal(chapter,id,at(profileRef,`/suppliedObjectives/${i}`)));
    if(profile.entry)entrance(await definition(profile.scene),profile.entry,at(profileRef,'/entry'));
    for(const [i,p] of (profile.items??[]).entries()){
      requireThat(inv,'ITEM.SLOT','Profile supplies an item to a chapter without inventory.',at(profileRef,`/items/${i}`));inv.rules.check(p,at(profileRef,`/items/${i}`));
      requireThat(!own(chapter.sharedItems??{},p.slot),'ITEM.SCOPE','Simulated entry items must use chapter slots.',at(profileRef,`/items/${i}/slot`));
    }
    if(inv)inv.rules.initial(profile);
    return { chapter, profile,itemDefs:inv?.items };
  }
  async function prepareScene(chapter, sceneRef, {preflight=false,entryPoint}={}) {
    requireThat(chapter.scenes.includes(sceneRef), 'REF.MEMBERSHIP', `Scene ${sceneRef} is outside this chapter.`);
    const original = await definition(sceneRef), location = await definition(original.location);
    entrance(original,entryPoint,at(sceneRef,'/entries'));
    const point=original.entries?.[entryPoint??original.defaultEntry];
    for(const [key,e] of Object.entries(original.entries??{}))for(const [id,[x,y]] of Object.entries(e.positions??{})){
      requireThat(x>=0&&x<=location.width&&y>=0&&y<=location.height,'ENTRY.BOUNDS','Entry position is outside the location.',at(sceneRef,`/entries/${key}/positions/${id}`));
    }
    const scene=point?.positions?{...original,objects:original.objects.map(o=>{
      return own(point.positions,o.id)?{...o,x:point.positions[o.id][0],y:point.positions[o.id][1]}:o;
    })}:original;
    requireThat(!manifest.budgets?.objects||scene.objects.length<=manifest.budgets.objects,'BUDGET.OBJECTS','Scene exceeds its configured object budget.',at(sceneRef,'/objects'));
    const library = new Map(), visiting = new Set(), ids=new Set([location.background,...guiImages]);
    if(game.hud?.fontAsset)ids.add(game.hud.fontAsset);
    if(scene.walker){
      ids.add(scene.walker.asset);const [x,y,w,h]=scene.walker.bounds;
      requireThat(x>=0&&y>=0&&x+w<=location.width&&y+h<=location.height,'WALK.BOUNDS','Walkable rectangle is outside the location.',at(sceneRef,'/walker/bounds'));
    }
    function walkPoint(point,path){
      if(!point)return;
      requireThat(scene.walker,'WALK.ACTOR','An approach requires a scene walker.',at(sceneRef,path));
      const [x,y,w,h]=scene.walker.bounds;
      requireThat(point[0]>=x&&point[0]<=x+w&&point[1]>=y&&point[1]<=y+h,'WALK.BOUNDS','Position is outside the walkable area.',at(sceneRef,path));
    }
    walkPoint(scene.walker?.start,'/walker/start');
    async function clip(ref) {
      if(library.has(ref))return;
      const doc=await definition(ref);
      for(const f of doc.frames){ids.add(f.asset);for(const part of f.parts??[])ids.add(part.asset);}
      library.set(ref,doc);
    }
    for(const layer of location.layers ?? []) {
      ids.add(layer.asset); if(layer.animation)await clip(layer.animation);
    }
    for(const [i,obj] of scene.objects.entries()) {
      walkPoint(obj.approach?.point,`/objects/${i}/approach/point`);
      for(const [id,v] of Object.entries(obj.verbs??{}))if(v.using)requireThat(own(chapter.inventory?.slots??{},v.using),'ITEM.SLOT','Unknown required item.',at(sceneRef,`/objects/${i}/verbs/${id}/using`));
      ids.add(obj.asset); if(obj.model)ids.add(obj.model.asset);
      if(obj.sprite) {
        for(const ref of Object.values(obj.sprite.states))await clip(ref);
        if(obj.sprite.speaker)library.set(obj.sprite.speaker,await definition(obj.sprite.speaker));
      }
    }
    async function prepare(ref, doc) {
      if (library.has(ref)) return;
      visiting.add(ref);
      if (doc.kind === 'dialogue') {
        for (const node of Object.values(doc.nodes)) library.set(node.speaker, await definition(node.speaker));
      } else if(doc.kind==='view') {
        for(const page of Object.values(doc.pages)){if(page.image)ids.add(page.image);if(page.model)ids.add(page.model.asset);}
      }
      if(doc.kind==='scene'){
        for(const [id,child] of Object.entries(doc.onObjective??{})){
          goal(chapter,id,at(ref,`/onObjective/${id}`)); await prepare(child,await definition(child));
        }
        for(const child of Object.values(doc.onEnter??{}))await prepare(child,await definition(child));
      }
      for(const [i,id] of (doc.presentationControl?.allow??[]).entries()){
        const obj=scene.objects.find(o=>o.id===id);
        requireThat(obj?.action.type==='core:feedback'&&!obj.approach,'SEQUENCE.CONTROL','A concurrent target must be an immediate observation.',at(ref,`/presentationControl/allow/${i}`));
      }
      for (const [call, , path] of calls(doc,{chapter:`chapter:${chapter.id}`,scene:sceneRef})) {
        const p = call.params;
        stateRefs(chapter,scene,call,s=>at(ref,`${path}/params${s}`));
        if (p.scene) requireThat(chapter.scenes.includes(p.scene), 'REF.MEMBERSHIP', 'Exit target is outside this chapter.', at(ref, `${path}/params/scene`));
        if(preflight&&p.scene&&p.entry)entrance(await definition(p.scene),p.entry,at(ref,`${path}/params/entry`));
        if (call.type==='core:focus') requireThat(scene.objects.some(o => o.id === p.target && o.x >= 0 && o.x <= location.width && o.y >= 0 && o.y <= location.height),
          'FOCUS.TARGET', 'Focus target must have an anchor inside the active location.', at(ref, `${path}/params/target`));
        if (call.type==='core:animate' || call.type==='core:effect') {
          const obj=scene.objects.find(o=>o.id===p.target);
          requireThat(obj,'ANIMATION.TARGET','Unknown scene instance.',at(ref,`${path}/params/target`));
          if(call.type==='core:animate') requireThat(obj.sprite && own(obj.sprite.states,p.state),'SPRITE.STATE','Unknown target animation state.',at(ref,`${path}/params/state`));
        }
        if(call.type==='core:sound')ids.add(p.asset);
        if(call.type==='core:visited' && p.node)requireThat(own((await definition(p.dialogue)).nodes,p.node),'REF.MISSING','Unknown node in history condition.',at(ref,`${path}/params/node`));
        const child = call.type==='core:visited'||call.type==='core:solved' ? null : p.event ?? p.dialogue ?? p.view ?? p.puzzle;
        if (child) {
          requireThat(!visiting.has(child), 'SEQUENCE.CYCLE', 'Recursive action invocation.', at(ref, path));
          await prepare(child, await definition(child));
        }
      }
      visiting.delete(ref); library.set(ref, doc);
    }
    await prepare(sceneRef, scene);
    if(game.hud?.buttons||game.hud?.components)await prepare(manifest.entryGame,game);
    if(chapter.inventory){
      // Recipes and item actions also use the shared scene-owned sequence executor.
      for(const ref of new Set(Object.values(chapter.inventory.slots)))await prepare(ref,await definition(ref));
      await prepare(`chapter:${chapter.id}`,chapter);
    }
    for(const ref of chapter.puzzles??[])await prepare(ref,await definition(ref));
    const media = new Map();
    await Promise.all([...ids].map(async id=>{
      try{media.set(id,await resolveAsset(id));}
      catch(error){
        // A broken enhancement must never hide a valid authored 2D alternative in play.
        if(preflight || registry[id].category!=='model' || !(error instanceof EngineError))throw error;
        warnings.set(id,{...diagnostic(error),severity:'warning'});
        media.set(id,{id,category:'model',unavailable:true});
      }
    }));
    const bytes=[...media.values()].reduce((s,m)=>s+(m.blob?.size??0),0);
    requireThat(!manifest.budgets?.sceneBytes||bytes<=manifest.budgets.sceneBytes,'BUDGET.SCENE','Scene exceeds its configured media budget.',at(sceneRef));
    return { scene, location, library, media,bytes,entryPoint:entryPoint??original.defaultEntry, cameraLeft:point?.cameraLeft??0 };
  }
  async function gameplaySignature() {
    // Conservative v1: even presentation edits inside a definition may require reset.
    // Localisation tables and media are intentionally outside this signature.
    const refs = Object.keys(definitions).sort();
    const docs = [];
    for (const ref of refs) docs.push(await definition(ref));
    return JSON.stringify([manifest.packageId, manifest.entryGame, refs, docs]);
  }
  function retainMedia(media) {
    for (const id of assets.keys()) if (!media.has(id)) assets.delete(id);
  }
  async function assetRequirements(chapterRef){
    const {chapter}=await entry(chapterRef);
    return {packageId:manifest.packageId,revision:manifest.revision,chapter:`chapter:${chapter.id}`,
      assets:await collectRequirements(chapter,prepareScene,registry,guiImages)};
  }
  return { manifest, game, language, webMetadata:entryWeb,base:base.href,contracts,skin,guiImages,definition, entry, prepareScene, resolveAsset, retainMedia, text, lookupText,assetRequirements,
    gameplaySignature,metrics:()=>({...metrics,cachedDefinitions:loaded.size,cachedAssets:assets.size}),diagnostics: () => structuredClone([...warnings.values()]) };
}

/** Preflight and collect publication metadata from the same package and language. */
export async function preflightPackage(root, options = {}) {
  const report = { scope: 'package', profile: options.mode ?? 'production', status: 'pending', diagnostics: [] };
  let publication;
  try {
    const pkg = await openPackage(root, options);
    report.packageId = pkg.manifest.packageId; report.revision = pkg.manifest.revision;
    publication=await webPublication(pkg);
    await pkg.gameplaySignature();
    for (const ref of pkg.game.chapters) {
      const { chapter } = await pkg.entry(ref);
      for (const profile of chapter.profiles) await pkg.entry(ref, profile);
      for (const scene of chapter.scenes) pkg.retainMedia((await pkg.prepareScene(chapter, scene,{preflight:true})).media);
    }
    report.diagnostics.push(...pkg.diagnostics()); report.status = 'passed';
  } catch (error) { report.status = 'failed'; report.diagnostics.push(diagnostic(error)); }
  return {report,publication:report.status==='passed'?publication:undefined};
}

/** Read-only whole-package validation; no renderer required. */
export async function validatePackage(root, options = {}) {
  return (await preflightPackage(root,options)).report;
}
