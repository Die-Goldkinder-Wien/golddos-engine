/** Movement is presentation-owned. Content validation ensures straight segments stay in the authored walkable rectangle. */
export function sceneWalker(spec,start,draw,reduced){
  if(!spec)return null;
  let position=[...(start??spec.start)],task,raf,paused=false;
  function stop(){if(raf!==undefined)cancelAnimationFrame(raf);raf=undefined;}
  function schedule(){if(task&&!paused&&raf===undefined)raf=requestAnimationFrame(tick);}
  function tick(now){
    raf=undefined;if(!task||paused)return;
    const [x,y]=task.point,dx=x-position[0],dy=y-position[1],d=Math.hypot(dx,dy);
    const step=reduced()?Infinity:spec.speed*Math.min(100,Math.max(0,now-task.last))/1000;
    task.last=now;
    const travel=Math.min(step,Math.max(0,d-task.reach));
    if(d>0)position=[position[0]+dx*travel/d,position[1]+dy*travel/d];
    draw();if(d-travel<=task.reach+.001)task.finish();else schedule();
  }
  return {
    position:()=>[...position],
    move({point,reach=0},signal){
      signal.throwIfAborted();
      return new Promise((ok,fail)=>{
        const abort=()=>finish(signal.reason);
        function finish(error){stop();task=undefined;signal.removeEventListener('abort',abort);error?fail(error):ok();}
        task={point,reach,last:performance.now(),finish};signal.addEventListener('abort',abort,{once:true});schedule();
      });
    },
    pause(value){paused=value;stop();if(task){task.last=performance.now();schedule();}},
    dispose(){task?.finish(new DOMException('Scene closed','AbortError'));stop();}
  };
}
