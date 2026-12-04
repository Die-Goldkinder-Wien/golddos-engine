/** A cue waits for media completion; a device without audio still has the same gameplay path. */
export function sceneSound(media, notify,volumeLevel=()=>1) {
  let current, paused=false;
  function play({asset,volume=1},signal) {
    signal.throwIfAborted();
    const item=media.get(asset);
    if(!item.blob){notify();return;}
    const audio=new Audio(), url=URL.createObjectURL(item.blob);
    const level=()=>{audio.volume=volume*volumeLevel();audio.muted=volumeLevel()===0;};level();
    return new Promise((ok,fail)=>{
      let closed=false;
      function finish(error){
        if(closed)return;closed=true;current=undefined;signal.removeEventListener('abort',abort);
        audio.onerror=audio.onended=audio.onstalled=null;
        audio.pause();audio.removeAttribute('src');audio.load();URL.revokeObjectURL(url);
        error?fail(error):ok();
      }
      function skip(){if(!closed){notify();finish();}}
      const abort=()=>finish(signal.reason);
      let attempt=0;
      function resume(){const n=++attempt;audio.play().catch(()=>{if(n===attempt&&!paused)skip();});}
      current={pause(){attempt++;audio.pause();},resume,finish,level};
      signal.addEventListener('abort',abort,{once:true});
      audio.onerror=skip;audio.onstalled=skip;audio.onended=()=>finish();audio.src=url;
      if(!paused)resume();
    });
  }
  return {play,level:()=>current?.level(),pause(value){if(value===paused)return;paused=value;value?current?.pause():current?.resume();},
    dispose(){current?.finish(new DOMException('Scene closed','AbortError'));}};
}
