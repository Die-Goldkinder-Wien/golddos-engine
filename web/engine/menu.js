import { diagnostic, requireThat } from './diagnostics.js';

const dictionaries = new Map();
export async function menuLabels(pkg) {
  const tag = [pkg.language,pkg.manifest.locales.default].map(x=>x.split('-')[0]).find(x=>['de','en'].includes(x)) ?? 'en';
  if (!dictionaries.has(tag)) dictionaries.set(tag,(async()=>{
    const r = await fetch(new URL(`./locales/${tag}.json`,import.meta.url),{redirect:'error'});
    requireThat(r.ok,'HUD.LOCALE','Menu language resource unavailable.');
    return r.json();
  })().catch(error=>{ dictionaries.delete(tag); throw error; }));
  const defaults = await dictionaries.get(tag);
  return key => pkg.lookupText(`engine.menu.${key}`) ?? defaults[key];
}

export function theme(element, config = {}) {
  for (const token of ['font','text','surface','accent']) if (config[token]) {
    element.style.setProperty(`--hud-${token}`,config[token]);
  }
}
export function button(text, invoke) {
  const b=document.createElement('button'); b.type='button'; b.textContent=text; b.onclick=invoke; return b;
}

/** Reused by the title screen and the scene-owned pause dialog. All navigation goes through the Engine. */
export function populateMenu(container, pkg, label, commands) {
  const h=document.createElement(commands.resume?'h2':'h1'), list=document.createElement('div'), info=document.createElement('p');
  const items=pkg.game.hud?.menu?.items ?? ['chapters','restart','fullscreen'];
  list.className='menu-items'; info.setAttribute('role','alert'); container.replaceChildren(h,list,info);
  let pending=false,live=true,screen;
  const add=(name,action)=>{const b=button(name,action);list.append(b);return b;};
  function page(title,name) {
    screen=name; h.textContent=title;list.replaceChildren();info.textContent='';
    if (container.tagName==='DIALOG') container.setAttribute('aria-label',title);
  }
  function first(){ list.querySelector('button:not(:disabled)')?.focus({preventScroll:true}); }
  async function run(work) {
    if (pending || !live) return;
    pending=true;list.inert=true;container.setAttribute('aria-busy','true');info.textContent=label('loading');
    try { await work(); if (live) info.textContent=''; }
    catch(error) { if(live){const d=diagnostic(error);info.textContent=`${d.code}: ${d.message}`;} }
    finally { pending=false;list.inert=false;container.removeAttribute('aria-busy');if(live && !container.contains(document.activeElement)) first(); }
  }
  function confirm(title,action) {
    page(title,'confirm');info.textContent=label('discard');add(label('back'),root);
    add(label('confirm'),()=>run(action));first();
  }
  async function chapters() {
    const entries=await Promise.all(pkg.game.chapters.map(async ref=>[ref,await pkg.definition(ref)]));
    if(!live)return;
    page(label('chapters'),'chapters');
    for (const [ref,chapter] of entries) {
      const name=chapter.title ? pkg.text(chapter.title) : pkg.lookupText(`chapter.${chapter.id}`) ?? chapter.id;
      add(name,()=>commands.resume ? confirm(name,()=>commands.select(ref)) : run(()=>commands.select(ref))).disabled=chapter.playerAccessible===false;
    }
    add(label('back'),root);
  }
  function root() {
    page(commands.resume ? label('paused') : pkg.game.title ? pkg.text(pkg.game.title) : label('title'),'root');
    if (commands.resume) add(label('resume'),commands.resume);
    else add(label('start'),()=>run(()=>commands.select(pkg.game.entryChapter)));
    if (commands.actions?.length) add(label('actions'),()=>{
      page(label('actions'),'actions');
      for (const a of commands.actions) add(a.label,a.invoke).disabled=!a.enabled;
      add(label('back'),root);first();
    });
    for (const id of items) {
      if(id==='chapters') add(label(id),()=>run(chapters));
      if(id==='restart' && commands.restart) add(label(id),()=>confirm(label(id),commands.restart));
      if(id==='fullscreen' && document.fullscreenEnabled) add(label(document.fullscreenElement?'windowed':id),()=>run(async()=>{
        if(document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen();
        if(live)root();
      }));
    }
    first();
  }
  root();
  return {
    back() { if (pending)return; if (screen!=='root') root(); else commands.resume?.(); },
    dispose() {live=false;}
  };
}
