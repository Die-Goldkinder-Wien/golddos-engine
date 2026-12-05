import { camera, drawOrder, pick } from './spatial.js';
import { EngineError, diagnostic } from './diagnostics.js';
import { configureHud } from './hud.js';
import { menuLabels, populateMenu, theme, explanation } from './menu.js';
import { sceneMotion } from './motion.js';
import { sceneModels } from './models.js';
import { sceneSound } from './sound.js';
import { inspectionPanel } from './inspection.js';
import { sceneWalker } from './walker.js';
import {typeface} from './typeface.js';
import {acquireSkin} from './gui-skin.js';
import {part,identify} from './gui-elements.js';

async function decode(media, pkg) {
  if (media.placeholder) return null;
  const image = new Image(), url = URL.createObjectURL(media.blob);
  try { image.src = url; await image.decode(); return image; }
  catch { throw new EngineError('ASSET.INVALID', `Cannot decode ${media.id}.`, {
    packageId: pkg.manifest.packageId, revision: pkg.manifest.revision, ref: media.id, file: media.path
  }); }
  finally { URL.revokeObjectURL(url); }
}

/** Stage decoded images and detached DOM. Keep the current scene until show(). */
export function createPresentation(mount, feedback, {onMount=()=>{}}={}) {
  let home,homeFont,homeSkin,volume=1;
  part(feedback,'alert');
  function mountScene(panel){
    // Keep the live alert with the HUD so overlay layout can stack it clear of the buttons.
    panel.append(feedback);mount.replaceChildren(panel);
  }
  return {
    async mainMenu(pkg,select,commands) {
      const label=await menuLabels(pkg), screen=document.createElement('section'),card=document.createElement('section');
      screen.className='home-screen gd-ui';part(screen,'home');card.className='home-card';part(card,'home-menu');screen.lang=pkg.language;theme(screen,pkg.game.hud);
      const font=pkg.game.hud?.fontAsset?await typeface(await pkg.resolveAsset(pkg.game.hud.fontAsset)):null,skin=await acquireSkin(pkg);
      homeSkin?.dispose();homeFont?.dispose();homeFont=font;homeFont?.apply(screen);homeSkin=skin;skin?.apply(screen);
      screen.append(card,feedback);mount.replaceChildren(screen);feedback.textContent='';
      home?.dispose();home=populateMenu(card,pkg,label,{select,...commands,icon:skin?.icon});
      onMount(pkg);
    },
    async prepare(pkg, { scene, location, media, library, cameraLeft=0,walkPosition }) {
    const images = new Map(await Promise.all([...media].filter(([,m])=>!m.category||m.category==='image')
      .map(async ([id, item]) => [id, await decode(item, pkg)])));
    for(const doc of library.values())if(doc.kind==='animation')doc.frames.forEach((frame,i)=>{
      for(const [j,{asset,rect}] of [frame,...(frame.parts??[])].entries()){
        const img=images.get(asset);
        if(img && rect && (rect[0]+rect[2]>img.naturalWidth || rect[1]+rect[3]>img.naturalHeight)){
          const ref=`animation:${doc.id}`;
          throw new EngineError('SPRITE.RECT','Sprite frame lies outside its image.',{
            ref,file:pkg.manifest.definitions[ref],pointer:`/frames/${i}${j?`/parts/${j-1}`:''}/rect`,revision:pkg.manifest.revision
          });
        }
      }
    });
    const el = tag => document.createElement(tag);
    const panel = el('section'), title = el('h1'), canvas = el('canvas'), controls = el('nav'), result = el('p');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new EngineError('RENDER.UNAVAILABLE', 'Canvas 2D is unavailable.');
    panel.lang = pkg.language;identify(panel,`scene:${scene.id}`);title.textContent = pkg.text(scene.title);title.tabIndex = -1;
    canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', title.textContent);
    controls.setAttribute('aria-label', title.textContent); result.setAttribute('role', 'status');
    const label=await menuLabels(pkg);
    const font=await typeface(media.get(pkg.game.hud?.fontAsset));
    const objects = [...scene.objects].sort(drawOrder), buttons = new Map();
    const layers = (location.layers ?? []).map(l => ({ ...l, scenery:true }));
    const drawList = [...layers, ...objects].sort((a,b) => (a.layer ?? 0)-(b.layer ?? 0) ||
      Number(!!b.scenery)-Number(!!a.scenery) || drawOrder(a,b));
    const completionText = pkg.text('engine.completed', { ref: 'engine:hud', pointer: '/engine.completed' });
    let cam, left=cameraLeft, enabled=[], visible=new Set(), activate, drag, locked=false, paused=false, pauseFocus;
    let live=[];
    let message='', loading=false, legacyComplete=false;
    function showMessage(){result.textContent=loading?label('loading'):legacyComplete?completionText:message;}
    function report(d){feedback.textContent=explanation(label,d);}
    const preference=matchMedia('(prefers-reduced-motion: reduce)');
    const contextual=pkg.contracts.catalogue.engineApi.minor>=5,input=pkg.game.hud?.input??{};
    const walker=sceneWalker(scene.walker,walkPosition,draw,()=>preference.matches);
    let hover;
    let simplified=false;
    let api;
    const quality=pkg.game.hud?.quality??{},motion=sceneMotion({scene,location,library},draw,{quality,reduced:()=>preference.matches,onMarker:(target,id)=>api?.marker(target,id),onSimplified(){
      simplified=true;if(!indicator.isConnected)panel.append(indicator);updateMode();
    }});
    const sound=sceneSound(media,()=>{message=label('soundUnavailable');showMessage();},()=>volume);
    const indicator=part(el('p'),'graphics-status');indicator.className='graphics-status';indicator.setAttribute('aria-live','polite');
    let models,inspection;
    function updateMode(){
      if(!panel.isConnected)return;
      const mode=models?.status()??'2d';
      panel.dataset.renderMode=mode;
      indicator.textContent=[models?label(`graphics.${mode}`):'',simplified?label('graphics.simplified'):''].filter(Boolean).join(' ');
      draw();inspection?.refresh();
    }
    const skin=await acquireSkin(pkg);
    const hud=configureHud(panel,title,canvas,controls,result,pkg,label,report,skin?.icon);
    try{models=await sceneModels(media,updateMode);}catch(error){skin?.dispose();hud.dispose();throw error;}
    if(models)panel.append(indicator);
    inspection=inspectionPanel(panel,images,models,label,hud.openMenu);
    const fire = (id,verb) => {
      feedback.textContent='';
      if(contextual){message=pkg.text(verb?scene.objects.find(o=>o.id===id).verbs[verb].label:scene.objects.find(o=>o.id===id).label);showMessage();}
      return activate(id,verb).then(() => {
        if(panel.isConnected && document.activeElement===document.body){
          const b=buttons.get(id),next=!b.disabled&&!b.hidden&&!controls.hidden?b:
            panel.querySelector('[data-ui]:not([hidden]) > button:not(:disabled):not([hidden])');
          next?.focus({preventScroll:true});
        }
      }).catch(error=>report(diagnostic(error)));
    };
    for (const o of objects) {
      const b = identify(el('button'),o.id);
      b.type = 'button'; b.textContent = pkg.text(o.label);
      b.onclick = () => fire(o.id); controls.append(b); buttons.set(o.id, b);
    }
    function paint(id, x, y, w, h, frame) {
      if(frame)id=frame.asset;
      const image = images.get(id);
      if (image && frame?.rect) ctx.drawImage(image,...frame.rect,x,y,w,h);
      else if (image) ctx.drawImage(image, x, y, w, h);
      else { ctx.fillStyle = '#d37add'; ctx.fillRect(x,y,w,h); ctx.fillStyle = '#121019'; ctx.fillText(id,x+3,y+14); }
      for(const part of frame?.parts??[]){
        ctx.save();ctx.translate(x+part.x,y+part.y);ctx.rotate((part.rotation??0)*Math.PI/180);
        paint(part.asset,0,0,part.width,part.height,part);ctx.restore();
      }
    }
    function draw() {
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      const dpr = Math.min(quality.maxPixelRatio??Infinity,devicePixelRatio||1);
      const w=Math.round(width*dpr), h=Math.round(height*dpr);
      if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;
      ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);
      cam = camera(location, width, height, left); left = cam.left;
      ctx.setTransform(dpr*cam.scale, 0, 0, dpr*cam.scale, dpr*(cam.pad-left*cam.scale), 0);
      paint(location.background, 0, 0, location.width, location.height);
      for (const o of drawList) {
        if (o.scenery) {
          const x=o.x+left*(1-(o.parallax??1));if(!o.animation&&(x+o.width<left||x>left+width/cam.scale))continue;
          paint(o.asset,x,o.y,o.width,o.height,motion.frame(o));
          continue;
        }
        if(!visible.has(o.id))continue;
        if(!o.sprite&&!o.rotation){
          const a=o.anchor?.[0]??.5,b=o.width*(o.scale??1);
          if(o.x+(1-a)*b<left||o.x-a*b>left+width/cam.scale)continue;
        }
        const [u,v] = o.anchor ?? [0.5,1];
        ctx.save(); ctx.translate(o.x,o.y); ctx.rotate((o.rotation ?? 0)*Math.PI/180); ctx.scale(o.scale ?? 1,o.scale ?? 1);
        ctx.globalAlpha = enabled.includes(o.id) ? 1 : 0.45;
        const x=-u*o.width, y=-v*o.height;
        const model=o.model && models?.image(o.model,o.width*dpr*cam.scale,o.height*dpr*cam.scale);
        if(model)ctx.drawImage(model,x,y,o.width,o.height);
        else paint(o.asset,x,y,o.width,o.height,motion.frame(o));
        if(hover===o.id && !locked && input.highlight!==false){
          ctx.strokeStyle=pkg.game.hud?.accent??'#ffc766';ctx.lineWidth=2/cam.scale;ctx.strokeRect(x,y,o.width,o.height);
        }
        motion.paintEffect(ctx,o,x,y);ctx.restore();
      }
      if(walker){const [x,y]=walker.position(),w=scene.walker;paint(w.asset,x-w.width/2,y-w.height,w.width,w.height);}
    }
    canvas.onpointerdown = e => {
      if (!e.isPrimary || e.button !== 0 || !cam || (locked&&!live.length)) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, left, moved: false };
      canvas.setPointerCapture(e.pointerId);
    };
    canvas.onpointermove = e => {
      if(contextual && !drag && cam && !locked && e.pointerType!=='touch'){
        const r=canvas.getBoundingClientRect(),found=pick(objects,enabled,cam,e.clientX-r.left,e.clientY-r.top);
        if(hover!==found){hover=found;canvas.style.cursor=hover?'pointer':'';canvas.title=hover?pkg.text(objects.find(o=>o.id===hover).label):'';draw();}
      }
      if (drag?.id !== e.pointerId) return;
      const dx = e.clientX-drag.x;
      drag.moved ||= Math.hypot(dx,e.clientY-drag.y) > (input.dragThreshold??5);
      if (drag.moved) { left = drag.left - dx/cam.scale; draw(); }
    };
    canvas.onpointerup = e => {
      if (drag?.id !== e.pointerId) return;
      const tap = !drag.moved && Math.hypot(e.clientX-drag.x, e.clientY-drag.y) <= (input.dragThreshold??5); drag = null;
      if (tap) {
        const box = canvas.getBoundingClientRect();
        const x=e.clientX-box.left,y=e.clientY-box.top,pad=contextual&&e.pointerType==='touch'?(input.touchPadding??10):0;
        const id=pick(objects,locked?live:enabled,cam,x,y,pad);
        if(id)fire(id);
        else if(contextual){
          const target=objects.find(o=>o.id===pick(objects,[...visible],cam,x,y,pad));
          message=target?.unavailable?pkg.text(target.unavailable):label(target?'action.unavailable':'action.empty');showMessage();
        }
      }
    };
    canvas.onlostpointercapture = canvas.onpointercancel = () => { drag = null; };
    canvas.onpointerleave=()=>{if(hover){hover=undefined;canvas.title='';canvas.style.cursor='';draw();}};
    const observer = new ResizeObserver(draw);
    function focus({target, durationMs = 180}, signal) {
      signal.throwIfAborted(); drag = null;
      const anchor = objects.find(o=>o.id===target);
      const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : durationMs;
      return new Promise((resolve,reject) => {
        const from = left;
        let frame,elapsed=0,last=performance.now(),next=move;
        function schedule(fn) { next=fn; if(!paused)frame=requestAnimationFrame(fn); }
        pauseFocus=()=>{ cancelAnimationFrame(frame);if(!paused){last=performance.now();schedule(next);} };
        function clean() { cancelAnimationFrame(frame);pauseFocus=undefined;signal.removeEventListener('abort',stop); }
        function stop() { clean();reject(signal.reason); }
        function move(now) {
          const box = canvas.getBoundingClientRect();
          if (!box.height || !box.width) { clean(); reject(new EngineError('FOCUS.HIDDEN','Scene viewport is hidden.')); return; }
          const visible = box.width*location.height/box.height;
          const to = Math.max(0, Math.min(location.width-visible,anchor.x-visible/2));
          elapsed+=Math.max(0,now-last);last=now;
          const t = duration ? Math.min(1,elapsed/duration) : 1;
          left = from + (to-from)*t; draw();
          if (t < 1) schedule(move);
          else schedule(time => {
            // A resize (e.g. phone rotation) between drawing and acknowledgement
            // must not let the following action start against a stale viewport.
            const rect = canvas.getBoundingClientRect();
            if (rect.width !== box.width || rect.height !== box.height) { move(time); return; }
            clean(); resolve();
          });
        }
        signal.addEventListener('abort',stop,{once:true}); schedule(move);
      });
    }
    function update(state) {
      enabled = state.enabled; visible=new Set(state.visible); locked = state.locked;live=state.live;
      if(paused!==state.paused){paused=state.paused;pauseFocus?.();motion.pause(paused);sound.pause(paused);walker?.pause(paused);}
      if (locked) drag = null;
      hud.update(state);
      for (const [id,b] of buttons){b.hidden=!visible.has(id);b.disabled=(locked&&!live.includes(id)) || !enabled.includes(id);}
      legacyComplete=state.completed && !state.progression;showMessage();draw();
    }
    return {
      show(state, dispatch,commands) {
        skin?.apply(panel);home?.dispose();home=undefined;homeSkin?.dispose();homeSkin=undefined;homeFont?.dispose();homeFont=undefined;font?.apply(panel);
        activate = dispatch;mountScene(panel);feedback.textContent='';
        api=commands;
        hud.connect({...commands,volume:()=>volume,setVolume:v=>{volume=v;sound.level();}},()=>objects.filter(o=>visible.has(o.id)).map(o=>({ id:o.id,label:pkg.text(o.label),enabled:!locked && enabled.includes(o.id),invoke:()=>fire(o.id) })));
        updateMode();update(state); observer.observe(canvas);motion.show();
        preference.addEventListener('change',motion.preferences);
        (title.hidden?panel.querySelector('[data-ui]:not([hidden]) > button:not(:disabled):not([hidden])'):title)?.focus({ preventScroll: true });
        onMount(pkg);
      },
      update, dialogue(line,...args){motion.speaking(line?.speakerRef);hud.dialogue(line,...args);}, focus,
      remount(state){mountScene(panel);update(state);onMount(pkg);},
      inspection:inspection.show, animate:motion.animate,effect:motion.effect,sound:sound.play,rendering:()=>simplified?`${models?.status()??'2d'}:simplified`:models?.status()??'2d',
      cameraLeft:()=>left, report,
      walkPosition:walker?.position,approach:walker?.move,frameMetrics:motion.metrics,
      loading(value){loading=value;canvas.setAttribute('aria-busy',String(value));showMessage();},
      feedback(value) {message=value;showMessage();},
      dispose() {
        preference.removeEventListener('change',motion.preferences);observer.disconnect();motion.dispose();sound.dispose();
        font?.dispose();walker?.dispose();inspection.dispose();models?.dispose();hud.dispose();skin?.dispose();
      }
    };
  } };
}
