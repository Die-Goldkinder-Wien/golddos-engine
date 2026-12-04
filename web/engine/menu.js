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
  const minor=pkg.contracts.catalogue.engineApi.minor, modern=minor>=4;
  const items=pkg.game.hud?.menu?.items ?? [...(minor>=5?['inventory','hints']:[]),...(modern?['objectives']:[]),'chapters','restart','fullscreen'];
  list.className='menu-items'; info.setAttribute('role','alert'); container.replaceChildren(h,list,info);
  let pending=false,live=true,screen,goBack;
  const add=(name,action)=>{const b=button(name,action);list.append(b);return b;};
  function page(title,name) {
    screen=name; goBack=root; h.textContent=title;list.replaceChildren();info.textContent='';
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
  function confirm(title,action,{notice='discard',accept='confirm',back=root}={}) {
    page(title,'confirm');info.textContent=label(notice);goBack=back;add(label('back'),back);
    add(label(accept),()=>run(action));first();
  }
  function select(ref,name,back=root){
    const state=commands.chapterStatus?.(ref)??'not-started';
    const saved=commands.hasCheckpoint?.(ref);
    if(modern && commands.progress?.().chapter===ref && saved){commands.resume();return;}
    if(modern && state==='completed' && !saved){
      confirm(label('replay'),()=>commands.select(ref),{notice:'replay.notice',accept:'replay',back});return;
    }
    if(!modern && commands.resume)confirm(name,()=>commands.select(ref));
    else run(()=>commands.select(ref));
  }
  async function chapters() {
    const entries=await Promise.all(pkg.game.chapters.map(async ref=>[ref,await pkg.definition(ref)]));
    if(!live)return;
    page(label('chapters'),'chapters');
    for (const [ref,chapter] of entries) {
      const name=chapter.title ? pkg.text(chapter.title) : pkg.lookupText(`chapter.${chapter.id}`) ?? chapter.id;
      const state=commands.chapterStatus?.(ref)??'not-started';
      const resumeReplay=state==='completed' && commands.hasCheckpoint?.(ref);
      const entry=modern ? `${name} · ${label(resumeReplay?'replay.resume':`chapter.${state}`)}` : name;
      add(entry,()=>select(ref,name,()=>run(chapters))).disabled=chapter.playerAccessible===false;
    }
    add(label('back'),root);
  }
  function objectives() {
    page(label('objectives'),'objectives');
    const data=commands.progress(),dl=document.createElement('ul');dl.className='goal-list';
    if(data.attempt==='replay'){
      const notice=document.createElement('p');notice.textContent=label('replay.active');list.append(notice);
    }
    for(const g of data.objectives){
      const li=document.createElement('li');
      li.textContent=`${pkg.text(g.label)} · ${label(g.earned?'goal.done':g.supplied?'goal.supplied':'goal.open')} · ${label(g.optional?'goal.optional':'goal.required')}`;
      dl.append(li);
    }
    for(const r of data.rewards){const li=document.createElement('li');li.textContent=`${label('reward')}: ${pkg.text(r.label)}`;dl.append(li);}
    list.append(dl);add(label('back'),root);first();
  }
  function note(value){const p=document.createElement('p');p.textContent=value;list.append(p);return p;}
  function play(action){
    if(!commands.canAct())return;
    commands.resume();
    Promise.resolve().then(action).catch(error=>commands.report(diagnostic(error)));
  }
  function bag(){
    page(label('inventory'),'inventory');const rows=commands.inventory();
    if(!rows.length)note(label('bag.empty'));
    for(const row of rows)add(`${pkg.text(row.name)} × ${row.count}`,()=>item(row));
    add(label('back'),root);first();
  }
  function item(row){
    page(pkg.text(row.name),'item');goBack=bag;note(pkg.text(row.description));
    if(row.action)add(label('bag.inspect'),()=>play(()=>commands.use(row.slot,'inspect'))).disabled=!commands.canAct();
    for(const t of row.targets)add(pkg.text(t.label),()=>play(()=>commands.verb(t.target,t.verb))).disabled=!commands.canAct();
    if(commands.inventory().length>1 || row.count>1)add(label('bag.combine'),()=>{
      page(label('bag.combine'),'combine');goBack=()=>item(row);
      for(const other of commands.inventory().filter(i=>i.slot!==row.slot||i.count>=2)){
        const recipes=row.recipes.filter(r=>r.slot===other.slot);
        if(!recipes.length)add(pkg.text(other.name),()=>{info.textContent=label('bag.noMatch');});
        for(const r of recipes)add(`${pkg.text(other.name)} · ${pkg.text(r.label)}`,()=>play(()=>commands.use(row.slot,r.n))).disabled=!commands.canAct();
      }
      add(label('back'),goBack);first();
    });
    add(label('back'),bag);first();
  }
  function hintList(){
    page(label('hints'),'hints');
    for(const p of commands.hints())add(pkg.text(p.title),()=>{
      page(pkg.text(p.title),'hint');goBack=hintList;
      let n=0;const line=note(pkg.text(p.hints[n]));
      if(p.hints.length>1){const more=add(label('hint.more'),()=>{line.textContent=pkg.text(p.hints[++n]);more.disabled=n===p.hints.length-1;});}
      add(label('back'),goBack);first();
    });
    add(label('back'),root);first();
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
    if(minor>=5 && commands.targets){
      const ts=commands.targets().filter(t=>t.visible&&t.verbs.some(v=>!v.using));
      if(ts.length)add(label('context.actions'),()=>{
        page(label('context.actions'),'verbs');
        for(const t of ts)for(const v of t.verbs.filter(v=>!v.using))
          add(pkg.text(v.label),()=>play(()=>commands.verb(t.id,v.id))).disabled=!t.enabled||!v.enabled||!commands.canAct();
        add(label('back'),root);first();
      });
    }
    for (const id of items) {
      if(id==='chapters') add(label(id),()=>run(chapters));
      if(id==='objectives' && commands.progress && (commands.progress().objectives.length||commands.progress().rewards.length))add(label(id),objectives);
      if(id==='inventory' && commands.inventory)add(label(id),bag);
      if(id==='hints' && commands.hints?.().length)add(label(id),hintList);
      if(id==='restart' && commands.restart) add(label(id),()=>{
        if(modern && commands.progress().status==='completed')
          confirm(label('replay'),commands.restart,{notice:'replay.notice',accept:'replay'});
        else confirm(label(id),commands.restart);
      });
      if(id==='fullscreen' && document.fullscreenEnabled) add(label(document.fullscreenElement?'windowed':id),()=>run(async()=>{
        if(document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen();
        if(live)root();
      }));
    }
    first();
  }
  root();
  return {
    chapters:()=>run(chapters),
    next:ref=>select(ref,label('next.chapter')),
    back() { if (pending)return; if (screen!=='root') goBack(); else commands.resume?.(); },
    dispose() {live=false;}
  };
}
