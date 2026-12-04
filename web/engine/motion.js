// One presentation clock per scene. World coordinates and hit regions never depend on a frame.
export function frameAt(frames, elapsed, loop) {
  const total=frames.reduce((t,f)=>t+f.ms,0);
  let t=loop ? elapsed%total : elapsed;
  for(const frame of frames){if(t<frame.ms)return frame;t-=frame.ms;}
  return frames.at(-1);
}

export function sceneMotion({scene,location,library}, draw, {
  request=cb=>requestAnimationFrame(cb), unschedule=id=>cancelAnimationFrame(id),
  reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches, onSimplified=()=>{},onMarker=()=>{},quality={}
}={}) {
  const actors=new Map(scene.objects.filter(o=>o.sprite).map(o=>[o.id,{
    sprite:o.sprite,state:o.sprite.initial,since:0,held:false
  }]));
  const layers=(location.layers??[]).filter(l=>l.animation);
  const tasks=new Map();
  let time=0,last,raf,started=false,paused=false,dead=false,speaker,speechStart=0,slowFrames=0,simplified=false;
  const samples=[];let frames=0;
  function base(a) {
    const speaking=speaker && a.sprite.speaker===speaker;
    return {ref:a.sprite.states[speaking?a.sprite.speaking:a.state],since:speaking?speechStart:a.since,held:!speaking&&a.held};
  }
  function ambient(){
    return quality.ambient!==false&&!simplified && !reduced() && (layers.some(l=>library.get(l.animation).frames.length>1) ||
      [...actors.values()].some(a=>{const b=base(a);return !b.held && library.get(b.ref).frames.length>1;}));
  }
  function schedule(){
    if(!started||dead||paused||raf!==undefined)return;
    if(!tasks.size&&!ambient()){last=undefined;return;}
    raf=request(tick);
  }
  function stopFrame(){if(raf!==undefined)unschedule(raf);raf=undefined;last=undefined;slowFrames=0;}
  function tick(now){
    raf=undefined;if(dead||paused)return;
    const dt=last===undefined?0:Math.max(0,now-last);time+=dt;last=now;
    frames++;if(dt){samples.push(dt);if(samples.length>120)samples.shift();}
    // Ignore isolated stalls/background-tab gaps. Only decorative detail is reduced.
    slowFrames=dt>45&&dt<200 ? slowFrames+1 : 0;
    if(!simplified&&slowFrames>=40){simplified=true;onSimplified();}
    // Keep the terminal image through a paint boundary even when the clock jumps.
    for (const task of tasks.values()) {
      const due=reduced()||time-task.since>=task.duration;
      while(task.markers?.length&&(due||time-task.since>=task.markers[0].at)){
        const {id}=task.markers.shift();onMarker(task.target,id);
      }
      if(due&&task.painted) {
        if(task.mode==='hold')Object.assign(actors.get(task.target),{state:task.state,held:true,since:time});
        task.finish();
      } else if(due)task.painted=true;
    }
    draw();schedule();
  }
  function run(spec,signal){
    signal.throwIfAborted();
    const key=`${spec.state?'clip':'effect'}:${spec.target}`;
    if(tasks.has(key))throw Error('Overlapping animation on the same instance.');
    return new Promise((ok,fail)=>{
      function finish(error){signal.removeEventListener('abort',abort);tasks.delete(key);error?fail(error):ok();}
      const abort=()=>{finish(signal.reason);draw();schedule();};
      tasks.set(key,{...spec,since:time,painted:false,finish});
      signal.addEventListener('abort',abort,{once:true});draw();schedule();
    });
  }
  return {
    metrics(){const ms=[...samples].sort((a,b)=>a-b);return {animationFrames:frames,frameP95Ms:ms.length?ms[Math.ceil(ms.length*.95)-1]:null,activeCues:tasks.size};},
    show(){started=true;schedule();},
    pause(value){if(paused===value)return;paused=value;stopFrame();schedule();},
    preferences(){stopFrame();draw();schedule();},
    speaking(ref){if(ref===speaker)return;speaker=ref;speechStart=time;draw();schedule();},
    frame(o){
      let ref,since=0,held=false,loop=true;
      if(o.scenery)ref=o.animation;
      else if(actors.has(o.id)){
        const task=tasks.get(`clip:${o.id}`);
        if(task){ref=o.sprite.states[task.state];since=task.since;loop=false;held=reduced();}
        else ({ref,since,held}=base(actors.get(o.id)));
      }
      if(!ref)return null;
      const frames=library.get(ref).frames;
      return held ? frames.at(-1) : frameAt(frames,reduced()||((simplified||quality.ambient===false)&&loop)?0:time-since,loop);
    },
    animate({target,state,mode='once'},signal){
      signal.throwIfAborted();
      const a=actors.get(target);
      if(mode==='loop'){Object.assign(a,{state,since:time,held:false});draw();schedule();return;}
      const frames=library.get(a.sprite.states[state]).frames;
      let duration=0;const markers=[];
      for(const f of frames){if(f.marker)markers.push({at:duration,id:f.marker});duration+=f.ms;}
      return run({target,state,mode,duration,markers},signal);
    },
    effect({target,style,color='#ffdc70',durationMs},signal){
      return run({target,style,color,duration:durationMs},signal);
    },
    paintEffect(ctx,o,x,y){
      const task=tasks.get(`effect:${o.id}`);
      if(!task||reduced()||simplified||quality.particles===false)return;
      const progress=Math.min(1,(time-task.since)/task.duration), strength=Math.sin(Math.PI*progress);
      ctx.save();ctx.globalAlpha*=strength;ctx.fillStyle=task.color;
      if(task.style==='fade')ctx.fillRect(x,y,o.width,o.height);
      else for(let i=0;i<8;i++){
        const a=i*Math.PI/4, r=(.15+.5*progress)*Math.min(o.width,o.height);
        ctx.beginPath();ctx.arc(x+o.width/2+r*Math.cos(a),y+o.height/2+r*Math.sin(a),3,0,Math.PI*2);ctx.fill();
      }
      ctx.restore();
    },
    dispose(){dead=true;stopFrame();for(const t of tasks.values())t.finish(new DOMException('Scene closed','AbortError'));}
  };
}
