import { openPackage } from './content.js';
import { createState } from './state.js';
import { EngineError, requireThat, diagnostic } from './diagnostics.js';
import { playAction } from './story.js';
import { sceneSuspension } from './suspension.js';
import { chapterJourney } from './journey.js';
import {targets,pack,guidance} from './interactions.js';

/** Same lifecycle for production, isolated preview and headless tests. */
export function createEngine({ open = openPackage, presentation, mode = 'production', language } = {}) {
  let active, busy = false, generation = 0, job, prompt, overlay, homeToken, loading;
  const trace = [], lifecycle=[], issues=[];
  function phase(ref,value,ctx=active){
    lifecycle.push({scene:ref,state:value,generation,chapter:ctx?`chapter:${ctx.chapter.id}`:null});
    if(lifecycle.length>128)lifecycle.shift();
  }
  function record(type, ref) {
    trace.push({ type, ref, generation, stateSequence: active.state.sequence });
    if (trace.length > 128) trace.shift();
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
    return { enabled, visible:objects.map(o=>o.id), paused, locked: paused || (!!job && ctx === active),
      completed:ctx.state.completed, nextChapter:ctx.chapter.completion?.nextChapter, progression,
      rewards:progression && ctx.state.completed ? rewardLabels(ctx) : [], replay:ctx.attempt.replay };
  }
  function rewardLabels(ctx){return ctx.attempt.book.rewards(ctx.attempt.chapter).map(id=>({id,label:ctx.chapter.completion.rewards[id]}));}
  function progress(ctx){
    return {chapter:`chapter:${ctx.chapter.id}`,attempt:ctx.attempt.replay?'replay':'play',
      status:ctx.attempt.book.status(ctx.attempt.chapter),objectives:ctx.state.objectives(),
      rewards:rewardLabels(ctx)};
  }
  async function stage(pkg, chapter, profile, scene, attempt, reason, entryPoint) {
    const load={scene,chapter}, before=active;loading=load;phase(scene,'loading',load);
    const timer=setTimeout(()=>{if(loading===load)before?.view?.loading?.(true);},160);
    try {
      const prepared = await pkg.prepareScene(chapter, scene,{entryPoint});
      const prior=attempt.visits.get(scene);
      if(prior && (reason==='resume'||reason==='refresh'||(prepared.scene.restoreCamera&&!entryPoint)))prepared.cameraLeft=prior.cameraLeft??prepared.cameraLeft;
      if(prior && reason==='resume')prepared.walkPosition=prior.walkPosition;
      const view = await presentation?.prepare(pkg, prepared);
      return {pkg,chapter,profile,scene,state:attempt.state,attempt,prepared,view,reason};
    } catch (error) {
      phase(scene,'unloaded',load);
      if (pkg === active?.pkg) pkg.retainMedia(active.prepared.media);
      throw error;
    } finally {clearTimeout(timer);if(loading===load){loading=undefined;before?.view?.loading?.(false);}}
  }
  function activate(next, fresh = false, owner, chain=0) {
    const token = generation + 1;
    if (job && job !== owner) { cancel(); job = undefined; }
    if(owner===job)job=undefined;
    const previous=active;
    if(previous){
      phase(previous.scene,'exiting',previous);
      const visit=previous.attempt.visits.get(previous.scene);
      if(visit){visit.cameraLeft=previous.view?.cameraLeft?.()??previous.prepared.cameraLeft;visit.walkPosition=previous.view?.walkPosition?.();}
    }
    next.state.enterScene(next.prepared.scene,['resume','refresh'].includes(next.reason));
    next.gate = sceneSuspension(paused => {
      if (active !== next) return;
      record(paused ? 'scene.suspended' : 'scene.resumed', `scene:${next.prepared.scene.id}`);
      phase(next.scene,paused?'suspended':'active',next);
      next.view?.update(viewState(next));
    });
    const current = () => requireThat(token === generation,'ACTION.STALE','Menu belongs to an inactive scene.');
    next.view?.show(viewState(next), (id,verb) => interact(id, token,verb), {
      suspend: () => { current(); return suspend(); },
      restart: () => { current(); return exclusive(()=>begin(next.pkg, next.attempt.chapter, `profile:${next.profile.id}`,undefined,next.attempt.book,'restart')); },
      select: ref => { current(); return exclusive(()=>begin(next.pkg,ref,undefined,undefined,next.attempt.book,'select')); },
      progress:()=>{current();return progress(next);},
      chapterStatus:ref=>{current();return next.attempt.book.status(ref);},
      hasCheckpoint:ref=>{current();return !!next.attempt.book.checkpoint(ref);},
      targets:()=>{current();return targets(next);},inventory:()=>{current();return pack(next);},
      hints:()=>{current();return guidance(next);},canAct:()=>!job&&!busy,
      use:(slot,command)=>{current();return useItem(slot,command);},
      verb:(id,verb)=>{current();return interact(id,token,verb);}
    });
    if (fresh) trace.length = 0;
    else if (active) record('scene.exited', `scene:${active.prepared.scene.id}`);
    active = next; generation = token; homeToken = undefined;
    previous?.view?.dispose();
    if(previous)phase(previous.scene,'unloaded',previous);
    const visits=next.attempt.visits, n=visits.get(next.scene)?.count??0;
    visits.set(next.scene,{count:n+(['resume','refresh'].includes(next.reason)?0:1), entry:next.prepared.entryPoint,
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
    }
  }
  async function begin(pkg, chapterRef=pkg.game.entryChapter, profileRef, scene, book=chapterJourney(), reason='first') {
    const modern=pkg.contracts.catalogue.engineApi.minor>=4;
    const saved=modern && reason==='select' ? book.checkpoint(chapterRef):undefined;
    const { chapter, profile,itemDefs } = await pkg.entry(chapterRef, saved?.profile??profileRef, scene);
    requireThat(mode !== 'production' || chapter.playerAccessible !== false, 'ENTRY.DENIED', 'This chapter is unavailable to players.');
    const replay=modern && book.status(chapterRef)==='completed';
    const attempt=saved??{chapter:chapterRef,profile:`profile:${profile.id}`,state:createState(chapter,profile,itemDefs),visits:new Map(),book,replay};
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
        await presentation.mainMenu(pkg, ref=>{
          requireThat(token===homeToken, 'ACTION.STALE','Start menu is no longer active.');
          return exclusive(()=>begin(pkg,ref,undefined,undefined,chapterJourney(),ref===pkg.game.entryChapter?'first':'direct'));
        });
      } else await begin(pkg,chapterRef,profileRef,scene,chapterJourney(),chapterRef||profileRef||scene?'direct':'first');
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
  function cancel() {
    job?.abort(new EngineError('ACTION.CANCELLED', 'Action cancelled.'));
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
    const { prepared, pkg, chapter, profile, state, view,attempt } = ctx;
    const owner = new AbortController(), { signal } = owner;
    const changed = () => {
      if(ctx!==active)return;
      if(attempt.book.finish(attempt,chapter))for(const id of attempt.book.rewards(attempt.chapter))record('reward.granted',`${attempt.chapter}/${id}`);
      view?.update(viewState(ctx));
    };
    function ask(line) {
      signal.throwIfAborted();
      return new Promise((resolve,reject) => {
        function settle(fn,arg) {
          if (prompt?.line !== line) return;
          prompt = undefined; signal.removeEventListener('abort',abort); view?.dialogue?.(null); fn(arg);
        }
        const abort = () => settle(reject,signal.reason);
        const respond = choice => {
          if (prompt?.line !== line || signal.aborted || ctx.gate.paused) return false;
          if (line.choices.length ? !line.choices.some(c=>c.id === choice) : choice !== null) return false;
          settle(resolve,choice); return true;
        };
        prompt = { line,respond }; signal.addEventListener('abort',abort,{ once:true });
        view?.dialogue?.(line,respond,cancel);
      });
    }
    function openView(page) {
      signal.throwIfAborted();
      requireThat(view?.inspection,'VIEW.UNAVAILABLE','This action requires an interactive view.');
      return new Promise((resolve,reject)=>{
        const release=ctx.gate.acquire();
        overlay=page;
        function settle(fn,arg) {
          if(overlay!==page)return;
          overlay=undefined;signal.removeEventListener('abort',abort);
          try{view.inspection(null);}finally{release();fn(arg);}
        }
        const abort=()=>settle(reject,signal.reason);
        const respond=id=>{
          if(overlay!==page||signal.aborted||ctx.gate.count!==1)return false;
          if(page.choices.length?!page.choices.some(c=>c.id===id):id!==null)return false;
          settle(resolve,id);return true;
        };
        signal.addEventListener('abort',abort,{once:true});
        try{view.inspection(page,respond,cancel);}catch(error){settle(reject,error);}
      });
    }
    job = owner;
    try {
      changed();
      if(target?.approach){
        requireThat(view?.approach,'WALK.UNAVAILABLE','Approach requires a movement completion signal.');
        await view.approach(target.approach,signal);
        for(let held; (held=ctx.gate.wait(signal));)await held;
        signal.throwIfAborted();record('actor.arrived',target.id);
      }
      const {destination,outcome} = await playAction(action, { state, library:prepared.library, text:pkg.text,scene:prepared.scene,
        atomic:pkg.contracts.catalogue.engineApi.minor>=5,
        record:(type,ref)=>{ if (active === ctx) record(type,ref); }, changed, signal, ask, wait:scope=>ctx.gate.wait(scope), chapter:`chapter:${chapter.id}`,
        delay:(ms,s)=>ctx.gate.delay(ms,s),
        focus:(params,scope)=>{
          requireThat(view?.focus,'FOCUS.UNAVAILABLE','This sequence requires a camera completion signal.');
          return view.focus(params,scope);
        }, feedback:message=>view?.feedback?.(message), openView,
        present:(method,p,scope)=>{
          requireThat(view?.[method],'RENDER.UNAVAILABLE',`This action requires ${method} presentation.`);
          return view[method](p,scope);
        },
        stageScene:(scene,point)=>stage(pkg,chapter,profile,scene,attempt,attempt.visits.has(scene)?'reentry':'first',point) });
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
    } finally { if (job === owner) { job = undefined; changed(); } }
  }
  function inspect() {
    return { ...status(), state: active?.state.inspect() ?? null, events: structuredClone(trace), dialogue: structuredClone(prompt?.line ?? null),
      view:structuredClone(overlay??null), rendering:active?.view?.rendering?.()??'2d',
      progression:active?progress(active):null, chapters:active?.attempt.book.inspect(active.pkg.game.chapters)??{},
      ...(active?.pkg.contracts.catalogue.engineApi.minor>=5 && {targets:targets(active),inventory:pack(active),guidance:guidance(active)}),
      entry:active?{reason:active.reason,point:active.prepared.entryPoint??null,visits:active.attempt.visits.get(active.scene).count}:null,
      lifecycle:structuredClone(lifecycle),diagnostics: [...(active?.pkg.diagnostics()??[]),...structuredClone(issues)], enabled: active ? viewState(active).enabled : [], assets: active ? [...active.prepared.media.values()]
        .map(({ id, path, placeholder }) => ({ id, path, placeholder })) : [] };
  }
  return { enter, interact, refresh, status, inspect, cancel, suspend, catalogue: () => active?.pkg.contracts.catalogue };
}
