import { openPackage } from './content.js';
import { createState } from './state.js';
import { EngineError, requireThat } from './diagnostics.js';
import { playAction } from './story.js';
import { sceneSuspension } from './suspension.js';

/** Same lifecycle for production, isolated preview and headless tests. */
export function createEngine({ open = openPackage, presentation, mode = 'production', language } = {}) {
  let active, busy = false, generation = 0, job, prompt, overlay, homeToken;
  const trace = [];
  function record(type, ref) {
    trace.push({ type, ref, generation, stateSequence: active.state.inspect().sequence });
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
      context: active ? { chapter: `chapter:${active.chapter.id}`, profile: `profile:${active.profile.id}`, scene: `scene:${active.prepared.scene.id}` } : null
    };
  }
  function viewState(ctx) {
    const enabled = ctx.prepared.scene.objects.filter(o => ctx.state.allows(o.when)).map(o => o.id);
    const paused = !!ctx.gate?.paused;
    return { enabled, paused, locked: paused || (!!job && ctx === active), completed: ctx.state.inspect().earned.completed };
  }
  async function stage(pkg, chapter, profile, scene, state) {
    try {
      const prepared = await pkg.prepareScene(chapter, scene);
      const view = await presentation?.prepare(pkg, prepared);
      return { pkg, chapter, profile, state, prepared, view };
    } catch (error) {
      if (pkg === active?.pkg) pkg.retainMedia(active.prepared.media);
      throw error;
    }
  }
  function activate(next, fresh = false, owner) {
    const token = generation + 1;
    if (job && job !== owner) { cancel(); job = undefined; }
    next.gate = sceneSuspension(paused => {
      if (active !== next) return;
      record(paused ? 'scene.suspended' : 'scene.resumed', `scene:${next.prepared.scene.id}`);
      next.view?.update(viewState(next));
    });
    const current = () => requireThat(token === generation,'ACTION.STALE','Menu belongs to an inactive scene.');
    next.view?.show(viewState(next), id => interact(id, token), {
      suspend: () => { current(); return suspend(); },
      restart: () => { current(); return exclusive(()=>begin(next.pkg, `chapter:${next.chapter.id}`, `profile:${next.profile.id}`)); },
      select: ref => { current(); return exclusive(()=>begin(next.pkg,ref)); }
    });
    if (fresh) trace.length = 0;
    else if (active) record('scene.exited', `scene:${active.prepared.scene.id}`);
    const previous = active;
    active = next; generation = token; homeToken = undefined;
    previous?.view?.dispose();
    next.pkg.retainMedia(next.prepared.media);
    record('scene.active', `scene:${next.prepared.scene.id}`);
  }
  async function begin(pkg, chapterRef, profileRef, scene) {
    const { chapter, profile } = await pkg.entry(chapterRef, profileRef, scene);
    requireThat(mode !== 'production' || chapter.playerAccessible !== false, 'ENTRY.DENIED', 'This chapter is unavailable to players.');
    activate(await stage(pkg, chapter, profile, profile.scene, createState(chapter, profile)), true);
  }
  async function enter(root, { chapter: chapterRef, profile: profileRef, scene, revision, mainMenu = false } = {}) {
    return exclusive(async () => {
      const pkg = await open(root, { mode, language, expectedRevision: revision });
      if (mode === 'production') requireThat(!profileRef && !scene, 'ENTRY.DENIED', 'Profile selection is development-only.');
      if (mainMenu && !chapterRef && !active && presentation?.mainMenu) {
        const token=Symbol();homeToken=token;
        await presentation.mainMenu(pkg, ref=>{
          requireThat(token===homeToken, 'ACTION.STALE','Start menu is no longer active.');
          return exclusive(()=>begin(pkg,ref));
        });
      } else await begin(pkg,chapterRef,profileRef,scene);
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
      const prepared = await pkg.prepareScene(chapter, context.scene);
      requireThat(await pkg.gameplaySignature() === await active.pkg.gameplaySignature(),
        'RESET_REQUIRED', 'Gameplay definitions changed. Reset explicitly to initialise the new revision.');
      const view = await presentation?.prepare(pkg, prepared);
      activate({ pkg, chapter, profile, prepared, state: active.state, view });
    });
  }
  function cancel() {
    job?.abort(new EngineError('ACTION.CANCELLED', 'Action cancelled.'));
  }
  function suspend() {
    requireThat(active && !busy,'ENGINE.BUSY','No available scene to suspend.');
    return active.gate.acquire();
  }
  async function interact(id, token = generation) {
    requireThat(active && token === generation, 'ACTION.STALE', 'Interaction belongs to an inactive scene.');
    requireThat(!active.gate.paused,'SCENE.SUSPENDED','Resume the scene before interacting.');
    requireThat(!job && !busy, 'ENGINE.BUSY', 'Another operation is in progress.');
    const ctx = active, { prepared, pkg, chapter, profile, state, view } = ctx;
    const obj = prepared.scene.objects.find(o => o.id === id);
    requireThat(obj && state.allows(obj.when), 'ACTION.UNAVAILABLE', 'Interaction is unavailable.');
    const owner = new AbortController(), { signal } = owner;
    const changed = () => { if (ctx === active) view?.update(viewState(ctx)); };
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
      const {destination,outcome} = await playAction(obj.action, { state, library:prepared.library, text:pkg.text,
        record:(type,ref)=>{ if (active === ctx) record(type,ref); }, changed, signal, ask, wait:scope=>ctx.gate.wait(scope), chapter:`chapter:${chapter.id}`,
        focus:(params,scope)=>{
          requireThat(view?.focus,'FOCUS.UNAVAILABLE','This sequence requires a camera completion signal.');
          return view.focus(params,scope);
        }, feedback:message=>view?.feedback?.(message), openView,
        present:(method,p,scope)=>{
          requireThat(view?.[method],'RENDER.UNAVAILABLE',`This action requires ${method} presentation.`);
          return view[method](p,scope);
        },
        stageScene:scene=>stage(pkg,chapter,profile,scene,state) });
      if (signal.aborted) { destination?.view?.dispose(); signal.throwIfAborted(); }
      if (destination) { activate(destination,false,owner); return 'active'; }
      return outcome;
    } catch (error) {
      if (signal.aborted) return 'cancelled';
      throw error;
    } finally { if (job === owner) { job = undefined; changed(); } }
  }
  function inspect() {
    return { ...status(), state: active?.state.inspect() ?? null, events: structuredClone(trace), dialogue: structuredClone(prompt?.line ?? null),
      view:structuredClone(overlay??null), rendering:active?.view?.rendering?.()??'2d',
      diagnostics: active?.pkg.diagnostics() ?? [], enabled: active ? viewState(active).enabled : [], assets: active ? [...active.prepared.media.values()]
        .map(({ id, path, placeholder }) => ({ id, path, placeholder })) : [] };
  }
  return { enter, interact, refresh, status, inspect, cancel, suspend, catalogue: () => active?.pkg.contracts.catalogue };
}
