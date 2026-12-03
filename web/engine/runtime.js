import { openPackage } from './content.js';
import { createState } from './state.js';
import { requireThat } from './diagnostics.js';

/** Same lifecycle for production, isolated preview and headless tests. */
export function createEngine({ open = openPackage, presentation, mode = 'production', language } = {}) {
  let active, busy = false, generation = 0;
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
      readiness: busy ? 'busy' : active ? 'active' : 'idle', runningRevision: active?.pkg.manifest.revision ?? null,
      context: active ? { chapter: `chapter:${active.chapter.id}`, profile: `profile:${active.profile.id}`, scene: `scene:${active.prepared.scene.id}` } : null
    };
  }
  function viewState(ctx) {
    const enabled = ctx.prepared.scene.objects.filter(o => ctx.state.allows(o.when)).map(o => o.id);
    return { enabled, completed: ctx.state.inspect().earned.completed };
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
  function activate(next, fresh = false) {
    const token = generation + 1;
    next.view?.show(viewState(next), id => interact(id, token));
    if (fresh) trace.length = 0;
    else if (active) record('scene.exited', `scene:${active.prepared.scene.id}`);
    active?.view?.dispose();
    active = next; generation = token;
    next.pkg.retainMedia(next.prepared.media);
    record('scene.active', `scene:${next.prepared.scene.id}`);
  }
  async function enter(root, { chapter: chapterRef, profile: profileRef, scene, revision } = {}) {
    return exclusive(async () => {
      const pkg = await open(root, { mode, language, expectedRevision: revision });
      if (mode === 'production') requireThat(!profileRef && !scene, 'ENTRY.DENIED', 'Profile selection is development-only.');
      const { chapter, profile } = await pkg.entry(chapterRef, profileRef, scene);
      requireThat(mode !== 'production' || chapter.playerAccessible !== false, 'ENTRY.DENIED', 'This chapter is unavailable to players.');
      activate(await stage(pkg, chapter, profile, profile.scene, createState(chapter, profile)), true);
    });
  }
  async function refresh(root, expectedRunningRevision, revision) {
    return exclusive(async () => {
      requireThat(mode !== 'production' && active, 'PREVIEW.CONTEXT', 'No active preview context.');
      requireThat(active.pkg.manifest.revision === expectedRunningRevision, 'REVISION.STALE', 'The running revision has changed.');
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
  async function interact(id, token = generation) {
    return exclusive(async () => {
      requireThat(active && token === generation, 'ACTION.STALE', 'Interaction belongs to an inactive scene.');
      const { prepared, pkg, chapter, profile, state, view } = active;
      const obj = prepared.scene.objects.find(o => o.id === id);
      requireThat(obj && state.allows(obj.when), 'ACTION.UNAVAILABLE', 'Interaction is unavailable.');
      const { type, params } = obj.action;
      if (type === 'core:run-event') {
        const event = prepared.events.get(params.event);
        if (event.once && state.hasRun(params.event)) return 'skipped';
        record('event.started', params.event);
        state.applyEvent(params.event, event);
        record('state.committed', params.event);
        record('event.completed', params.event);
      } else if (type === 'core:transition') {
        activate(await stage(pkg, chapter, profile, params.scene, state));
        return 'active';
      } else if (type === 'core:complete-chapter') {
        if (!state.complete()) return 'skipped';
        record('chapter.completed', `chapter:${chapter.id}`);
      }
      view?.update(viewState(active));
      return 'completed';
    });
  }
  function inspect() {
    return { ...status(), state: active?.state.inspect() ?? null, events: structuredClone(trace),
      diagnostics: active?.pkg.diagnostics() ?? [], enabled: active ? viewState(active).enabled : [], assets: active ? [...active.prepared.media.values()]
        .map(({ id, path, placeholder }) => ({ id, path, placeholder })) : [] };
  }
  return { enter, interact, refresh, status, inspect };
}
