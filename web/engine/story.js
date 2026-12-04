import { requireThat } from './diagnostics.js';

/** One scene-owned invocation. Event transactions span nested steps and user/presentation waits. */
export async function playAction(first, { state, library, text, record, changed, signal, ask, focus, feedback, stageScene, chapter, wait }) {
  let destination;
  const check = () => signal.throwIfAborted();
  async function checkpoint() {
    for (let held; (held = wait());) await held;
    check();
  }
  function commit(tx, ref) {
    check();
    if (tx.commit()) { record('state.committed', ref); changed(); }
  }
  async function steps(list, frame) {
    for (const step of list ?? []) {
      await checkpoint();
      if ((frame?.tx ?? state).allows(step.when)) await action(step, frame);
      if (destination) break;
    }
  }
  async function event(ref, parent) {
    const doc = library.get(ref), frame = parent ?? { tx:state.begin(), done:[] };
    if (doc.once && frame.tx.hasRun(ref)) return 'skipped';
    record('event.started', ref);
    try {
      await steps(doc.effects ?? doc.steps, frame); await checkpoint();
      if (doc.once) frame.tx.mark(ref);
      frame.done.push(['event.completed', ref]);
      if (!parent) {
        commit(frame.tx, ref);
        for (const [type,id] of frame.done) record(type,id);
      }
    } catch (error) { record(signal.aborted ? 'event.cancelled' : 'event.failed',ref); throw error; }
  }
  async function dialogue(ref, frame) {
    const doc = library.get(ref);
    let current = doc.entry;
    record('dialogue.started',ref);
    try {
      while (current && !destination) {
        await checkpoint();
        const node = doc.nodes[current];
        const options = node.choices?.filter(c => (frame?.tx ?? state).allows(c.when)) ?? [];
        const choiceId = await ask({ ref, node:current, speaker:text(library.get(node.speaker).name), text:text(node.text),
          choices:options.map(c=>({id:c.id,label:text(c.label)})) });
        await checkpoint();
        const choice = options.find(c=>c.id === choiceId);
        requireThat(node.choices ? !!choice : choiceId === null, 'DIALOGUE.CHOICE', 'Unavailable dialogue response.');
        if (choice) { record('dialogue.choice',`${ref}/${current}/${choice.id}`); await steps(choice.steps, frame); }
        current = choice ? choice.next : node.next;
      }
      if (destination) { record('dialogue.cancelled',ref); return; }
      await steps(doc.onComplete, frame); await checkpoint();
      record('dialogue.completed',ref);
    } catch (error) { record(signal.aborted ? 'dialogue.cancelled' : 'dialogue.failed', ref); throw error; }
  }
  async function action({type,params:p}, frame) {
    check();
    switch (type) {
      case 'core:run-event': return event(p.event,frame);
      case 'core:dialogue': return dialogue(p.dialogue,frame);
      case 'core:focus': await focus(p); await checkpoint(); record('camera.focused',p.target); break;
      case 'core:feedback': feedback(text(p.text)); break;
      case 'core:transition': destination = await stageScene(p.scene); check(); break;
      case 'core:set-flag': {
        const tx = frame?.tx ?? state.begin(); tx.set(p); if (!frame) commit(tx,p.key); break;
      }
      case 'core:complete-chapter': {
        if (frame) { if (frame.tx.complete()) frame.done.push(['chapter.completed',chapter]); }
        else if (state.complete()) { record('chapter.completed',chapter); changed(); }
        else return 'skipped';
        break;
      }
      default: requireThat(false,'CAPABILITY.UNSUPPORTED',`Unsupported action ${type}.`);
    }
  }
  try { const outcome = await action(first) ?? 'completed'; await checkpoint(); return { destination, outcome }; }
  catch (error) { destination?.view?.dispose(); throw error; }
}
