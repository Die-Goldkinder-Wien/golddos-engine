/** Skip only presentation. The parent job and its state transaction continue normally. */
export function sequenceControl(config,owner){
  let shortened=false;const cues=new Set();
  return {
    allow:config?.allow??[],get canSkip(){return !!config?.skip&&!shortened;},
    skip(){if(!this.canSkip)return;shortened=true;for(const c of cues)c.abort();},
    async decorative(work,parent=owner){
      parent.throwIfAborted();if(shortened)return;
      const cue=new AbortController(),abort=()=>cue.abort(parent.reason);
      cues.add(cue);parent.addEventListener('abort',abort,{once:true});
      try{return await work(cue.signal);}catch(error){if(!shortened||parent.aborted)throw error;}
      finally{cues.delete(cue);parent.removeEventListener('abort',abort);}
    }
  };
}
