import { camera, drawOrder, pick } from './spatial.js';
import { EngineError, diagnostic } from './diagnostics.js';
import { configureHud } from './hud.js';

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
export function createPresentation(mount, feedback) {
  return { async prepare(pkg, { scene, location, media }) {
    const images = new Map(await Promise.all([...media].map(async ([id, item]) => [id, await decode(item, pkg)])));
    const el = tag => document.createElement(tag);
    const panel = el('section'), title = el('h1'), canvas = el('canvas'), controls = el('nav'), result = el('p');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new EngineError('RENDER.UNAVAILABLE', 'Canvas 2D is unavailable.');
    panel.lang = pkg.language; title.textContent = pkg.text(scene.title); title.tabIndex = -1;
    canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', title.textContent);
    controls.setAttribute('aria-label', title.textContent); result.setAttribute('role', 'status');
    const dialogue = configureHud(panel,title,canvas,controls,result,pkg);
    const objects = [...scene.objects].sort(drawOrder), buttons = new Map();
    const layers = (location.layers ?? []).map(l => ({ ...l, scenery:true }));
    const drawList = [...layers, ...objects].sort((a,b) => (a.layer ?? 0)-(b.layer ?? 0) ||
      Number(!!b.scenery)-Number(!!a.scenery) || drawOrder(a,b));
    const completionText = pkg.text('engine.completed', { ref: 'engine:hud', pointer: '/engine.completed' });
    let cam, left = 0, enabled = [], activate, drag, locked = false, message = '';
    const fire = id => activate(id).then(() => {
      if (panel.isConnected && document.activeElement === document.body && !buttons.get(id).disabled) buttons.get(id).focus({preventScroll:true});
    }).catch(error => { const d = diagnostic(error); feedback.textContent = `${d.code}: ${d.message}`; });
    for (const o of objects) {
      const b = el('button');
      b.type = 'button'; b.textContent = pkg.text(o.label);
      b.onclick = () => fire(o.id); controls.append(b); buttons.set(o.id, b);
    }
    function paint(id, x, y, w, h) {
      const image = images.get(id);
      if (image) ctx.drawImage(image, x, y, w, h);
      else { ctx.fillStyle = '#d37add'; ctx.fillRect(x,y,w,h); ctx.fillStyle = '#121019'; ctx.fillText(id,x+3,y+14); }
    }
    function draw() {
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      const dpr = devicePixelRatio || 1;
      canvas.width = Math.round(width*dpr); canvas.height = Math.round(height*dpr);
      cam = camera(location, width, height, left); left = cam.left;
      ctx.setTransform(dpr*cam.scale, 0, 0, dpr*cam.scale, dpr*(cam.pad-left*cam.scale), 0);
      paint(location.background, 0, 0, location.width, location.height);
      for (const o of drawList) {
        if (o.scenery) {
          paint(o.asset,o.x + left*(1-(o.parallax ?? 1)),o.y,o.width,o.height);
          continue;
        }
        const [u,v] = o.anchor ?? [0.5,1];
        ctx.save(); ctx.translate(o.x,o.y); ctx.rotate((o.rotation ?? 0)*Math.PI/180); ctx.scale(o.scale ?? 1,o.scale ?? 1);
        ctx.globalAlpha = enabled.includes(o.id) ? 1 : 0.45;
        paint(o.asset,-u*o.width,-v*o.height,o.width,o.height); ctx.restore();
      }
    }
    canvas.onpointerdown = e => {
      if (!e.isPrimary || e.button !== 0 || !cam || locked) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, left, moved: false };
      canvas.setPointerCapture(e.pointerId);
    };
    canvas.onpointermove = e => {
      if (drag?.id !== e.pointerId) return;
      const dx = e.clientX-drag.x;
      drag.moved ||= Math.hypot(dx,e.clientY-drag.y) > 5;
      if (drag.moved) { left = drag.left - dx/cam.scale; draw(); }
    };
    canvas.onpointerup = e => {
      if (drag?.id !== e.pointerId) return;
      const tap = !drag.moved && Math.hypot(e.clientX-drag.x, e.clientY-drag.y) <= 5; drag = null;
      if (tap) {
        const box = canvas.getBoundingClientRect();
        const id = pick(objects, enabled, cam, e.clientX-box.left,e.clientY-box.top);
        if (id) fire(id);
      }
    };
    canvas.onlostpointercapture = canvas.onpointercancel = () => { drag = null; };
    const observer = new ResizeObserver(draw);
    function focus({target, durationMs = 180}, signal) {
      signal.throwIfAborted(); drag = null;
      const anchor = objects.find(o=>o.id===target);
      canvas.scrollIntoView({block:'nearest',behavior:'instant'});
      const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : durationMs;
      return new Promise((resolve,reject) => {
        const from = left, start = performance.now();
        let frame;
        function stop() { cancelAnimationFrame(frame); signal.removeEventListener('abort',stop); reject(signal.reason); }
        function move(now) {
          const box = canvas.getBoundingClientRect();
          if (!box.height || !box.width) { signal.removeEventListener('abort',stop); reject(new EngineError('FOCUS.HIDDEN','Scene viewport is hidden.')); return; }
          const visible = box.width*location.height/box.height;
          const to = Math.max(0, Math.min(location.width-visible,anchor.x-visible/2));
          const t = duration ? Math.min(1,Math.max(0,(now-start)/duration)) : 1;
          left = from + (to-from)*t; draw();
          if (t < 1) frame = requestAnimationFrame(move);
          else frame = requestAnimationFrame(time => {
            // A resize (e.g. phone rotation) between drawing and acknowledgement
            // must not let the following action start against a stale viewport.
            const rect = canvas.getBoundingClientRect();
            if (rect.width !== box.width || rect.height !== box.height) { move(time); return; }
            signal.removeEventListener('abort',stop); resolve();
          });
        }
        signal.addEventListener('abort',stop,{once:true}); frame = requestAnimationFrame(move);
      });
    }
    function update(state) {
      enabled = state.enabled; locked = state.locked;
      if (locked) drag = null;
      for (const [id,b] of buttons) b.disabled = locked || !enabled.includes(id);
      result.textContent = state.completed ? completionText : message; draw();
    }
    return {
      show(state, dispatch) {
        activate = dispatch; mount.replaceChildren(panel); feedback.textContent = '';
        update(state); observer.observe(canvas); title.focus({ preventScroll: true });
      },
      update, dialogue, focus,
      feedback(value) { message = value; result.textContent = value; },
      dispose() { dialogue(null); observer.disconnect(); }
    };
  } };
}
