// A modal owns a lease on one scene. Releasing it must not resume a different scene/modal.
export function sceneSuspension(notify, clock={now:()=>performance.now(),set:(fn,ms)=>setTimeout(fn,ms),clear:id=>clearTimeout(id)}) {
  const leases = new Set(), waiting = new Set(), timers=new Set();
  function release(lease) {
    if (!leases.delete(lease) || leases.size) return;
    notify(false);
    for (const timer of timers)timer.resume();
    for (const resume of [...waiting]) resume();
  }
  return {
    get paused() { return leases.size > 0; },
    get count() { return leases.size; },
    acquire() {
      const lease = Symbol(); leases.add(lease);
      if (leases.size === 1){for(const timer of timers)timer.pause();notify(true);}
      return () => release(lease);
    },
    delay(ms,signal){
      signal.throwIfAborted();
      return new Promise((ok,fail)=>{
        let remaining=ms, start, id;
        const timer={
          pause(){if(id!==undefined){clock.clear(id);id=undefined;remaining=Math.max(0,remaining-(clock.now()-start));}},
          resume(){start=clock.now();id=clock.set(()=>{clean();ok();},remaining);}
        };
        function clean(){if(id!==undefined)clock.clear(id);timers.delete(timer);signal.removeEventListener('abort',abort);}
        const abort=()=>{clean();fail(signal.reason);};
        signal.addEventListener('abort',abort,{once:true});timers.add(timer);if(!leases.size)timer.resume();
      });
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
