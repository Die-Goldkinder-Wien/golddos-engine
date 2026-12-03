import { requireThat } from './diagnostics.js';

/** One chapter in one play context. Profile values are never written to earned records. */
export function createState(chapter, profile) {
  const defaults = { ...chapter.flags }, supplied = { ...profile.flags };
  let earned = { flags: {}, once: [], completed: false }, sequence = 0;
  const effective = () => ({ ...defaults, ...supplied, ...earned.flags });
  return {
    allows(when) { return !when || effective()[when.params.key] === when.params.value; },
    hasRun(ref) { return earned.once.includes(ref); },
    applyEvent(ref, event) {
      if (event.once && earned.once.includes(ref)) return false;
      const flags = { ...earned.flags };
      for (const { type, params: { key, value } } of event.effects) {
        requireThat(type === 'core:set-flag' && Object.hasOwn(defaults, key) && typeof value === 'boolean',
          'STATE.OPERATION', 'Invalid chapter flag operation.');
        flags[key] = value;
      }
      earned = { ...earned, flags, once: event.once ? [...earned.once, ref] : earned.once };
      sequence++;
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
