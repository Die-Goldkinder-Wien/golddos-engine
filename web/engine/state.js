import { requireThat } from './diagnostics.js';

/** One chapter in one play context. Profile values are never written to earned records. */
export function createState(chapter, profile) {
  const defaults = { ...chapter.flags }, supplied = { ...profile.flags };
  let earned = { flags: {}, once: [], completed: false }, sequence = 0;
  const effective = () => ({ ...defaults, ...supplied, ...earned.flags });
  function begin() {
    const base = sequence, draft = structuredClone(earned);
    let dirty = false, closed = false;
    return {
      allows(when) { return !when || ({ ...defaults, ...supplied, ...draft.flags })[when.params.key] === when.params.value; },
      hasRun(ref) { return draft.once.includes(ref); },
      mark(ref) { if (!draft.once.includes(ref)) { draft.once.push(ref); dirty = true; } },
      set({key, value}) {
        requireThat(Object.hasOwn(defaults,key) && typeof value === 'boolean', 'STATE.OPERATION', 'Invalid chapter flag operation.');
        draft.flags[key] = value; dirty = true;
      },
      complete() {
        if (draft.completed) return false;
        draft.completed = true; dirty = true; return true;
      },
      commit() {
        requireThat(!closed && base === sequence, 'STATE.CONFLICT', 'Transaction is no longer current.');
        closed = true;
        if (dirty) { earned = structuredClone(draft); sequence++; }
        return dirty;
      }
    };
  }
  return {
    begin,
    allows(when) { return !when || effective()[when.params.key] === when.params.value; },
    hasRun(ref) { return earned.once.includes(ref); },
    applyEvent(ref, event) {
      if (event.once && earned.once.includes(ref)) return false;
      const tx = begin();
      for (const { type, params } of event.effects) {
        requireThat(type === 'core:set-flag','STATE.OPERATION','Unsupported state operation.');
        tx.set(params);
      }
      if (event.once) tx.mark(ref);
      tx.commit();
      return true;
    },
    complete() {
      if (earned.completed) return false;
      earned = { ...earned, completed: true }; sequence++;
      return true;
    },
    inspect() {
      return structuredClone({ sequence, effectiveFlags: effective(), supplied, earned });
    }
  };
}
