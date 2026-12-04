// A modal owns a lease on one scene. Releasing it must not resume a different scene/modal.
export function sceneSuspension(notify) {
  const leases = new Set(), waiting = new Set();
  function release(lease) {
    if (!leases.delete(lease) || leases.size) return;
    notify(false);
    for (const resume of [...waiting]) resume();
  }
  return {
    get paused() { return leases.size > 0; },
    get count() { return leases.size; },
    acquire() {
      const lease = Symbol(); leases.add(lease);
      if (leases.size === 1) notify(true);
      return () => release(lease);
    },
    wait(signal) {
      signal.throwIfAborted();
      if (!leases.size) return;
      return new Promise((resolve,reject) => {
        function clear() { waiting.delete(resume); signal.removeEventListener('abort',abort); }
        function resume() { clear(); resolve(); }
        function abort() { clear(); reject(signal.reason); }
        waiting.add(resume); signal.addEventListener('abort',abort,{ once:true });
      });
    }
  };
}
