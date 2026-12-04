import { openPackage } from './content.js';
import { createState } from './state.js';
import { EngineError, requireThat, diagnostic } from './diagnostics.js';
import { playAction } from './story.js';
import { sceneSuspension } from './suspension.js';
import { chapterJourney } from './journey.js';
import {targets,pack,guidance} from './interactions.js';
import {sharedWorld} from './variables.js';
import {snapshot,restoreSnapshot} from './snapshots.js';
import {browserSlots,slotSession} from './slot-store.js';
import {sequenceControl} from './sequence-control.js';
import {guiButton,guiState} from './gui-content.js';

/** Same lifecycle for production, isolated preview and headless tests. */
export function createEngine({ open = openPackage, presentation, mode = 'production', language,storage=browserSlots() } = {}) {
  let active, busy = false, generation = 0, job, prompt, overlay, homeToken, loading;
  const trace = [], lifecycle=[], issues=[],sessions=new Map(), listeners=new Set();
  let transitionMs=0,inputMs=0,background=false,backgroundLease;
  const hasSlots=pkg=>!!pkg.game.saves&&mode==='production';
  function saves(pkg){
    if(!hasSlots(pkg))return;
    const key=`${pkg.base}|${pkg.manifest.packageId}|${pkg.manifest.revision}`;
    if(!sessions.has(key))sessions.set(key,slotSession(pkg,storage));
    return sessions.get(key);
  }
  function autosave(ctx){
    if(!ctx.pkg.game.saves?.auto||mode!=='production')return;
    const p=saves(ctx.pkg).auto(snapshot(ctx));
    p?.catch(error=>{
      const d=diagnostic(error);issues.push(d);if(issues.length>32)issues.shift();
      if(ctx.attempt.book===active?.attempt.book)active.view?.report?.(d);
    });
  }
  function storageCommands(pkg,current,playing){
    const slots=saves(pkg);
    if(!slots)return {};
    return {
      slots:()=>{current();return slots.list();},
      load:(id,expected)=>{current();return exclusive(async()=>{
        requireThat(!job,'ENGINE.BUSY','Loading requires an idle gameplay checkpoint.');
        const {version,record}=await slots.read(id);
        requireThat(expected===version,'SAVE.CONFLICT','This slot has changed.');requireThat(record,'SAVE.EMPTY','This slot is empty.');
        const {attempt,chapter,profile}=await restoreSnapshot(pkg,record,mode);
        const next=await stage(pkg,chapter,profile,attempt.scene,attempt,'load',attempt.visits.get(attempt.scene).entry);
        activate(next,true);slots.accept(id,version);
      });},
      erase:(id,expected)=>{current();return exclusive(()=>slots.write(id,expected,null));},
      ...(playing && pkg.game.saves.manual && {save:(id,expected)=>{current();return exclusive(()=>{
        requireThat(!job,'ENGINE.BUSY','Saving requires an idle gameplay checkpoint.');
        return slots.write(id,expected,snapshot(active));
      });}})
    };
  }
  function phase(ref,value,ctx=active){
    lifecycle.push({scene:ref,state:value,generation,chapter:ctx?`chapter:${ctx.chapter.id}`:null});
    if(lifecycle.length>128)lifecycle.shift();
  }
  function record(type, ref,detail) {
    const event={type,ref,generation,stateSequence:active.state.sequence,...(detail&&{detail})};
    trace.push(event);
    if (trace.length > 128) trace.shift();
    for(const sub of listeners)if((!sub.type||sub.type===type)&&(!sub.ref||sub.ref===ref)){
      try{sub.fn(structuredClone(event));}catch{/* Observer failures cannot roll back a commit. */}
    }
  }
  async function exclusive(work) {
    requireThat(!busy, 'ENGINE.BUSY', 'Another operation is in progress.');
    busy = true;
    try { return await work(); } finally { busy = false; }
  }
  function status() {
    return {
      readiness: busy ? 'busy' : active ? 'active' : 'idle', suspended: !!active?.gate?.paused, runningRevision: active?.pkg.manifest.revision ?? null,
      loading:loading?.scene??null,
      context: active ? { chapter: `chapter:${active.chapter.id}`, profile: `profile:${active.profile.id}`, scene: `scene:${active.prepared.scene.id}` } : null
    };
  }
  function viewState(ctx) {
    const objects=ctx.prepared.scene.objects.filter(o=>ctx.state.allows(o.visibleWhen));
    const enabled = objects.filter(o => ctx.state.allows(o.when)).map(o => o.id);
    const paused = !!ctx.gate?.paused;
    const progression=ctx.pkg.contracts.catalogue.engineApi.minor>=4;
    return { enabled, visible:objects.map(o=>o.id), paused, locked: paused || (!!job && ctx === active),gui:guiState(ctx,hasSlots(ctx.pkg)),
      completed:ctx.state.completed, nextChapter:ctx.chapter.completion?.nextChapter, progression,
      rewards:progression && ctx.state.completed ? rewardLabels(ctx) : [], replay:ctx.attempt.replay,
      live:ctx===active&&!paused&&!prompt&&!overlay ? job?.control.allow.filter(id=>enabled.includes(id))??[]:[],skippable:ctx===active&&!!job?.control.canSkip&&!paused&&!prompt&&!overlay };
  }
  function rewardLabels(ctx){return ctx.attempt.book.rewards(ctx.attempt.chapter).map(id=>({id,label:ctx.chapter.completion.rewards[id]}));}
  function progress(ctx){
    return {chapter:`chapter:${ctx.chapter.id}`,attempt:ctx.attempt.replay?'replay':'play',
      status:ctx.attempt.book.status(ctx.attempt.chapter),objectives:ctx.state.objectives(),
      rewards:rewardLabels(ctx)};
  }
  async function stage(pkg, chapter, profile, scene, attempt, reason, entryPoint) {
    const start=performance.now();
    const load={scene,chapter}, before=active;loading=load;phase(scene,'loading',load);
    const timer=setTimeout(()=>{if(loading===load)before?.view?.loading?.(true);},160);
    try {
      const prepared = await pkg.prepareScene(chapter, scene,{entryPoint});
      const prior=attempt.visits.get(scene);
      if(prior && (['resume','refresh','load'].includes(reason)||(prepared.scene.restoreCamera&&!entryPoint)))prepared.cameraLeft=prior.cameraLeft??prepared.cameraLeft;
      if(prior && ['resume','load'].includes(reason))prepared.walkPosition=prior.walkPosition;
      const view = await presentation?.prepare(pkg, prepared);
      return {pkg,chapter,profile,scene,state:attempt.state,attempt,prepared,view,reason};
    } catch (error) {
      phase(scene,'unloaded',load);
      if (pkg === active?.pkg) pkg.retainMedia(active.prepared.media);
      throw error;
    } finally {transitionMs=performance.now()-start;clearTimeout(timer);if(loading===load){loading=undefined;before?.view?.loading?.(false);}}
  }
  function activate(next, fresh = false, owner, chain=0) {
    const token = generation + 1;
    const previous=active;
    if(previous){
      const visit=previous.attempt.visits.get(previous.scene);
      if(visit){visit.cameraLeft=previous.view?.cameraLeft?.()??previous.prepared.cameraLeft;visit.walkPosition=previous.view?.walkPosition?.();}
    }
    const undoEntry=next.state.enterScene(next.prepared.scene,['resume','refresh','load'].includes(next.reason));
    next.gate = sceneSuspension(paused => {
      if (active !== next) return;
      record(paused ? 'scene.suspended' : 'scene.resumed', `scene:${next.prepared.scene.id}`);
      phase(next.scene,paused?'suspended':'active',next);
      next.view?.update(viewState(next));
    });
    const current = () => requireThat(token === generation,'ACTION.STALE','Menu belongs to an inactive scene.');
    next.dispatch=(id,verb)=>interact(id,token,verb);
    next.commands={
      suspend: () => { current(); return suspend(); },
      restart: () => { current(); return exclusive(()=>begin(next.pkg, next.attempt.chapter, `profile:${next.profile.id}`,undefined,next.attempt.book,'restart')); },
      select: ref => { current(); return exclusive(()=>begin(next.pkg,ref,undefined,undefined,next.attempt.book,'select')); },
      progress:()=>{current();return progress(next);},
      chapterStatus:ref=>{current();return next.attempt.book.status(ref);},
      hasCheckpoint:ref=>{current();return !!next.attempt.book.checkpoint(ref);},
      targets:()=>{current();return targets(next);},inventory:()=>{current();return pack(next);},
      hints:()=>{current();return guidance(next);},canAct:()=>!job&&!busy,
      guiButton:id=>{current();return guiButton(next,id,hasSlots(next.pkg));},
      guiAction:id=>{
        current();ready(token);
        const b=next.pkg.game.hud?.buttons?.[id],condition=guiButton(next,id,hasSlots(next.pkg));
        requireThat(b?.action&&condition?.visible&&condition.enabled,'ACTION.UNAVAILABLE','GUI action is unavailable.');
        return execute(next,b.action,0);
      },
      canTranslate:()=>!busy&&(!job||!!prompt),
      skip:()=>{current();if(!next.gate.paused&&!prompt&&!overlay){job?.control.skip();next.view?.update(viewState(next));}},
      marker:(target,id)=>{current();record('animation.marker',`${target}/${id}`);},
      ...storageCommands(next.pkg,current,true),
      language:tag=>{current();return changeLanguage(tag);},
      use:(slot,command)=>{current();return useItem(slot,command);},
      verb:(id,verb)=>{current();return interact(id,token,verb);}
    };
    try{next.view?.show(viewState(next),next.dispatch,next.commands);}
    catch(error){
      undoEntry();next.view?.dispose();phase(next.scene,'unloaded',next);
      if(previous){previous.pkg.retainMedia(previous.prepared.media);previous.view?.remount?.(viewState(previous));}
      throw error;
    }
    if(previous)phase(previous.scene,'exiting',previous);
    if(job && job!==owner)cancel();
    job=undefined;
    if (fresh) trace.length = 0;
    else if (active) record('scene.exited', `scene:${active.prepared.scene.id}`);
    active = next; generation = token; homeToken = undefined;
    previous?.view?.dispose();
    backgroundLease?.();backgroundLease=background?next.gate.acquire():undefined;
    if(previous)phase(previous.scene,'unloaded',previous);
    const visits=next.attempt.visits, n=visits.get(next.scene)?.count??0;
    visits.set(next.scene,{count:n+(['resume','refresh','load'].includes(next.reason)?0:1), entry:next.prepared.entryPoint,
      cameraLeft:next.prepared.cameraLeft});
    next.attempt.scene=next.scene;next.attempt.book.visit(next.attempt);
    next.pkg.retainMedia(next.prepared.media);
    record('scene.active', `scene:${next.prepared.scene.id}`);
    phase(next.scene,'active',next);
    const hooks=next.prepared.scene.onEnter, hook=hooks?.[next.reason] ??
      (['direct','replay','restart'].includes(next.reason)?hooks?.first:undefined);
    if(hook && next.reason!=='refresh'){
      const failed=error=>{
        if(active!==next)return;
        const d=diagnostic(error);issues.push({...d,scene:next.scene,event:hook});if(issues.length>32)issues.shift();
        next.view?.report?.(d);
      };
      if(chain>=16)failed(new EngineError('SCENE.ENTRY_CYCLE','Automatic entry transition limit reached.'));
      else execute(next,{type:'core:run-event',params:{event:hook}},chain+1).catch(failed);
    }else if(!['load','refresh'].includes(next.reason))autosave(next);
  }
  const newJourney=pkg=>chapterJourney(sharedWorld(pkg.game.variables));
  async function begin(pkg, chapterRef=pkg.game.entryChapter, profileRef, scene, book=newJourney(pkg), reason='first') {
    const modern=pkg.contracts.catalogue.engineApi.minor>=4;
    const saved=modern && reason==='select' ? book.checkpoint(chapterRef):undefined;
    const { chapter, profile,itemDefs } = await pkg.entry(chapterRef, saved?.profile??profileRef, scene);
    requireThat(mode !== 'production' || chapter.playerAccessible !== false, 'ENTRY.DENIED', 'This chapter is unavailable to players.');
    const replay=modern && book.status(chapterRef)==='completed';
    const world=replay?sharedWorld(pkg.game.variables,book.world.values,book.world.items):book.world;
    const attempt=saved??{chapter:chapterRef,profile:`profile:${profile.id}`,state:createState(chapter,profile,itemDefs,world),visits:new Map(),book,world,replay};
    const target=saved?.scene??profile.scene;
    const context=saved?'resume':replay?'replay':reason==='select'?'direct':reason;
    activate(await stage(pkg,chapter,profile,target,attempt,context,saved?saved.visits.get(target)?.entry:profile.entry),true);
  }
  async function enter(root, { chapter: chapterRef, profile: profileRef, scene, revision, mainMenu = false } = {}) {
    return exclusive(async () => {
      const pkg = await open(root, { mode, language, expectedRevision: revision });
      if (mode === 'production') requireThat(!profileRef && !scene, 'ENTRY.DENIED', 'Profile selection is development-only.');
      if (mainMenu && !chapterRef && !active && presentation?.mainMenu) {
        const token=Symbol();homeToken=token;
        const current=()=>requireThat(token===homeToken,'ACTION.STALE','Start menu is no longer active.');
        await presentation.mainMenu(pkg, ref=>{
          current();return exclusive(()=>begin(pkg,ref,undefined,undefined,newJourney(pkg),ref===pkg.game.entryChapter?'first':'direct'));
        },storageCommands(pkg,current,false));
      } else await begin(pkg,chapterRef,profileRef,scene,newJourney(pkg),chapterRef||profileRef||scene?'direct':'first');
    });
  }
  async function refresh(root, expectedRunningRevision, revision) {
    return exclusive(async () => {
      requireThat(mode !== 'production' && active, 'PREVIEW.CONTEXT', 'No active preview context.');
      requireThat(active.pkg.manifest.revision === expectedRunningRevision, 'REVISION.STALE', 'The running revision has changed.');
      requireThat(!job,'ENGINE.BUSY','Refresh requires an idle gameplay checkpoint.');
      const pkg = await open(root, { mode, language, expectedRevision: revision });
      requireThat(pkg.manifest.packageId === active.pkg.manifest.packageId, 'ENTRY.PACKAGE', 'A refresh cannot switch packages.');
      const context = status().context, { chapter, profile } = await pkg.entry(context.chapter, context.profile);
      // Validate before comparing: malformed edits report the referring field, not RESET_REQUIRED.
      const prepared = await pkg.prepareScene(chapter, context.scene,{entryPoint:active.prepared.entryPoint});
      requireThat(await pkg.gameplaySignature() === await active.pkg.gameplaySignature(),
        'RESET_REQUIRED', 'Gameplay definitions changed. Reset explicitly to initialise the new revision.');
      prepared.cameraLeft=active.view?.cameraLeft?.()??active.prepared.cameraLeft;
      prepared.walkPosition=active.view?.walkPosition?.();
      const view = await presentation?.prepare(pkg, prepared);
      activate({ ...active, pkg, chapter, profile, prepared, view,reason:'refresh' });
    });
  }
  function changeLanguage(tag){return exclusive(async()=>{
    requireThat(active&&(!job||prompt),'ENGINE.BUSY','Language switching requires an idle scene or dialogue line.');
    requireThat(Object.hasOwn(active.pkg.manifest.locales.files,tag),'LOCALE.TAG','Language is unavailable.');
    const ctx=active,reading=prompt,{pkg:old,attempt,scene}=ctx;
    const pkg=await open(old.base,{mode,language:tag,expectedRevision:old.manifest.revision});
    const {chapter,profile}=await pkg.entry(attempt.chapter,attempt.profile);
    const prepared=await pkg.prepareScene(chapter,scene,{entryPoint:active.prepared.entryPoint});
    prepared.cameraLeft=active.view?.cameraLeft?.()??active.prepared.cameraLeft;
    prepared.walkPosition=active.view?.walkPosition?.();
    const view=await presentation?.prepare(pkg,prepared);
    if(ctx!==active||reading!==prompt){view?.dispose();throw new EngineError('ACTION.STALE','Reading position changed during language selection.');}
    if(reading){
      // Keep the transaction, answer callback, suspended scene and logical node; replace presentation only.
      ctx.view?.dispose();Object.assign(ctx,{pkg,prepared,chapter,profile,view});
      view?.show(viewState(ctx),ctx.dispatch,ctx.commands);
      const {line}=reading,node=prepared.library.get(line.ref).nodes[line.node];
      line.speaker=pkg.text(prepared.library.get(node.speaker).name);line.text=pkg.text(node.text);
      for(const c of line.choices)c.label=pkg.text(node.choices.find(x=>x.id===c.id).label);
      view?.dialogue?.(line,reading.respond,cancel);
    }else activate({ ...active, pkg, chapter, profile, prepared, view,reason:'refresh' });
    language=tag;
  });}
  function cancel() {
    job?.abort(new EngineError('ACTION.CANCELLED', 'Action cancelled.'));
  }
  function setBackground(value){
    if(value===background)return;background=value;
    if(value)backgroundLease=active?.gate.acquire();else{backgroundLease?.();backgroundLease=undefined;}
  }
  function suspend() {
    requireThat(active && !busy,'ENGINE.BUSY','No available scene to suspend.');
    return active.gate.acquire();
  }
  function ready(token=generation){
    requireThat(active && token === generation, 'ACTION.STALE', 'Interaction belongs to an inactive scene.');
    requireThat(!active.gate.paused,'SCENE.SUSPENDED','Resume the scene before interacting.');
    requireThat(!job && !busy, 'ENGINE.BUSY', 'Another operation is in progress.');
  }
  async function useItem(slot,command){
    ready();
    const item=pack(active).find(i=>i.slot===slot);
    requireThat(item,'ITEM.MISSING','This item is not in the player inventory.');
    if(command==='inspect' && item.action)return execute(active,active.prepared.library.get(active.chapter.inventory.slots[slot]).action,0);
    const recipe=item.recipes.find(r=>r.n===command);
    requireThat(recipe,'ITEM.COMBINATION','These items do not have an available combination.');
    return execute(active,active.chapter.inventory.recipes[recipe.n].action,0);
  }
  async function interact(id, token = generation, verb) {
    if(active && token===generation && !busy && !verb && job && !prompt && !overlay && viewState(active).live.includes(id)){
      const p=active.prepared.scene.objects.find(o=>o.id===id).action.params;
      active.view?.feedback?.(active.pkg.text(p.text,undefined,Object.fromEntries(Object.entries(p.args??{}).map(([k,v])=>[k,active.state.value(v)])),p.args));
      record('interaction.observed',id);return 'completed';
    }
    ready(token);
    const obj = active.prepared.scene.objects.find(o => o.id === id);
    requireThat(obj && active.state.allows(obj.visibleWhen) && active.state.allows(obj.when), 'ACTION.UNAVAILABLE', 'Interaction is unavailable.');
    if(verb!==undefined){
      requireThat(Object.hasOwn(obj.verbs??{},verb),'ACTION.UNAVAILABLE','Unknown contextual action.');
      const v=obj.verbs[verb];
      requireThat(active.state.allows(v.when)&&(!v.using||active.state.allows({type:'core:item',params:{slot:v.using}})),'ACTION.UNAVAILABLE','Contextual action is unavailable.');
      return execute(active,v.action,0,obj);
    }
    return execute(active,obj.action,0,obj);
  }
  async function execute(ctx,action,chain,target) {
    const start=performance.now();
    const { prepared, pkg, chapter, state, view,attempt } = ctx;
    const owner = new AbortController(), { signal } = owner;
    owner.control=sequenceControl(action.type==='core:run-event'?prepared.library.get(action.params.event).presentationControl:undefined,signal);
    const changed = () => {
      if(ctx!==active)return;
      if(attempt.book.finish(attempt,chapter))for(const id of attempt.book.rewards(attempt.chapter))record('reward.granted',`${attempt.chapter}/${id}`);
      ctx.view?.update(viewState(ctx));
    };
    function ask(line) {
      signal.throwIfAborted();
      return new Promise((resolve,reject) => {
        function settle(fn,arg) {
          if (prompt?.line !== line) return;
          prompt = undefined; signal.removeEventListener('abort',abort); ctx.view?.dialogue?.(null); fn(arg);
        }
        const abort = () => settle(reject,signal.reason);
        const respond = choice => {
          if (prompt?.line !== line || signal.aborted || ctx.gate.paused || busy) return false;
          if (line.choices.length ? !line.choices.some(c=>c.id === choice) : choice !== null) return false;
          settle(resolve,choice); return true;
        };
        prompt = { line,respond }; signal.addEventListener('abort',abort,{ once:true });
        ctx.view?.dialogue?.(line,respond,cancel);
      });
    }
    function openView(page) {
      signal.throwIfAborted();
      requireThat(ctx.view?.inspection,'VIEW.UNAVAILABLE','This action requires an interactive view.');
      return new Promise((resolve,reject)=>{
        const release=ctx.gate.acquire();
        overlay=page;
        function settle(fn,arg) {
          if(overlay!==page)return;
          overlay=undefined;signal.removeEventListener('abort',abort);
          try{ctx.view.inspection(null);}finally{release();fn(arg);}
        }
        const abort=()=>settle(reject,signal.reason);
         const respond=id=>{
           if(overlay!==page||signal.aborted||ctx.gate.count!==1)return false;
           if(page.input&&id&&typeof id==='object'&&typeof id.input==='string'&&id.input.length<=128){
             settle(resolve,{input:id.input});return true;
           }
           if(page.input&&id===null)return false;
          if(page.choices.length?!page.choices.some(c=>c.id===id):id!==null)return false;
          settle(resolve,id);return true;
        };
        signal.addEventListener('abort',abort,{once:true});
        try{ctx.view.inspection(page,respond,cancel);}catch(error){settle(reject,error);}
      });
    }
    job = owner;
    try {
      changed();
      if(target)inputMs=performance.now()-start;
      if(target?.approach){
        requireThat(view?.approach,'WALK.UNAVAILABLE','Approach requires a movement completion signal.');
        await view.approach(target.approach,signal);
        for(let held; (held=ctx.gate.wait(signal));)await held;
        signal.throwIfAborted();record('actor.arrived',target.id);
      }
      const {destination,outcome} = await playAction(action, { state, library:prepared.library, text:(...args)=>ctx.pkg.text(...args),scene:prepared.scene,
        atomic:pkg.contracts.catalogue.engineApi.minor>=5,language:()=>ctx.pkg.language,
        control:owner.control,
        record:(type,ref,detail)=>{ if (active === ctx) record(type,ref,detail); }, changed, signal, ask, wait:scope=>ctx.gate.wait(scope), chapter:`chapter:${chapter.id}`,
        delay:(ms,s)=>ctx.gate.delay(ms,s),
        focus:(params,scope)=>{
          requireThat(ctx.view?.focus,'FOCUS.UNAVAILABLE','This sequence requires a camera completion signal.');
          return ctx.view.focus(params,scope);
        }, feedback:message=>ctx.view?.feedback?.(message), openView,
        present:(method,p,scope)=>{
          requireThat(ctx.view?.[method],'RENDER.UNAVAILABLE',`This action requires ${method} presentation.`);
          return ctx.view[method](p,scope);
        },
        stageScene:(scene,point)=>stage(ctx.pkg,ctx.chapter,ctx.profile,scene,attempt,attempt.visits.has(scene)?'reentry':'first',point) });
      if (signal.aborted) { destination?.view?.dispose(); signal.throwIfAborted(); }
      if (destination) { activate(destination,false,owner,chain); return 'active'; }
      return outcome;
    } catch (error) {
      if (signal.aborted) return 'cancelled';
      if(active===ctx && pkg.contracts.catalogue.engineApi.minor>=5){
        issues.push({...diagnostic(error),scene:ctx.scene,action:action.type,...(target&&{target:target.id})});
        if(issues.length>32)issues.shift();
      }
      throw error;
    } finally { if (job === owner) { job = undefined; changed();autosave(ctx); } }
  }
  function inspect() {
    return { ...status(), state: active?.state.inspect() ?? null, events: structuredClone(trace), dialogue: structuredClone(prompt?.line ?? null),
      view:structuredClone(overlay??null), rendering:active?.view?.rendering?.()??'2d',
      metrics:active?{...active.pkg.metrics(),sceneMediaBytes:active.prepared.bytes,transitionMs,inputDispatchMs:inputMs,...active.view?.frameMetrics?.()}:null,
      progression:active?progress(active):null, chapters:active?.attempt.book.inspect(active.pkg.game.chapters)??{},
      ...(active?.pkg.contracts.catalogue.engineApi.minor>=5 && {targets:targets(active),inventory:pack(active),guidance:guidance(active)}),
      entry:active?{reason:active.reason,point:active.prepared.entryPoint??null,visits:active.attempt.visits.get(active.scene).count}:null,
      lifecycle:structuredClone(lifecycle),diagnostics: [...(active?.pkg.diagnostics()??[]),...structuredClone(issues)], enabled: active ? viewState(active).enabled : [], assets: active ? [...active.prepared.media.values()]
        .map(({ id, path, placeholder }) => ({ id, path, placeholder })) : [] };
  }
  return { enter, interact, refresh, status, inspect, cancel, suspend, changeLanguage,setBackground,
    subscribe(filter,fn){const s={...filter,fn};listeners.add(s);return ()=>listeners.delete(s);},catalogue: () => active?.pkg.contracts.catalogue };
}
