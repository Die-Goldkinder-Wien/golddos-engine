import { diagnostic, requireThat } from './diagnostics.js';
import {button,part,decorate} from './gui-elements.js';
import {titleDrawer} from './menu-dialog.js';
export {button} from './gui-elements.js';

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
    element.style.setProperty(`--gd-config-${token}`,config[token]);
  }
}
export function explanation(label,d){return `${d.code}: ${label(`error.${d.code.toLowerCase()}`)??d.message}`;}

/** Reused by the title screen and the scene-owned pause dialog. All navigation goes through the Engine. */
export function populateMenu(container, pkg, label, commands, {entryPage,closeDrawer}={}) {
  const homeCard=!commands.resume&&!closeDrawer;
  const h=part(document.createElement(homeCard?'h1':'h2'),'menu-heading'), list=part(document.createElement('div'),'menu-items'), info=part(document.createElement('p'),'menu-notice');
  const minor=pkg.contracts.catalogue.engineApi.minor, modern=minor>=4;
  const items=pkg.game.hud?.menu?.items ?? [...(minor>=5?['inventory','hints']:[]),...(modern?['objectives']:[]),'chapters','restart','fullscreen'];
  list.className='menu-items'; info.setAttribute('role','alert'); container.replaceChildren(h,list,info);
  const close=closeDrawer&&button(label('close'),closeDrawer,'close');
  if(close)container.append(close);
  const {buttons={},menu={}}=pkg.game.hud??{},pages=menu.pages??{};
  let pending=false,live=true,screen,goBack,returnTo=root,drawer;
  const add=(name,action,id)=>{const b=button(name,action,id);list.append(b);return b;};
  function page(title,name) {
    screen=name;container.dataset.page=name;delete container.dataset.item;goBack=returnTo;h.textContent=title;list.replaceChildren();info.textContent='';
    if (container.tagName==='DIALOG') container.setAttribute('aria-label',title);
  }
  function first(){ (list.querySelector('button:not(:disabled)')??close)?.focus({preventScroll:true}); }
  async function run(work) {
    if (pending || !live) return;
    pending=true;list.inert=true;container.setAttribute('aria-busy','true');info.textContent=label('loading');
    try { await work(); if (live) info.textContent=''; }
    catch(error) { if(live)info.textContent=explanation(label,diagnostic(error)); }
    finally { pending=false;list.inert=false;container.removeAttribute('aria-busy');if(live && !container.contains(document.activeElement)) first(); }
  }
  function backButton(back=returnTo){goBack=back;return add(label('back'),back,'back');}
  function confirm(title,action,{notice='discard',accept='confirm',back=returnTo}={}) {
    page(title,'confirm');info.textContent=label(notice);backButton(back);
    add(label(accept),()=>run(action),'confirm');first();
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
      add(entry,()=>select(ref,name,()=>run(chapters)),ref).disabled=chapter.playerAccessible===false;
    }
    backButton();
  }
  function objectives() {
    page(label('objectives'),'objectives');
    const data=commands.progress(),dl=part(document.createElement('ul'),'objectives');dl.className='goal-list';
    if(data.attempt==='replay'){
      const notice=document.createElement('p');notice.textContent=label('replay.active');list.append(notice);
    }
    for(const g of data.objectives){
      const li=document.createElement('li');li.dataset.id=g.id;
      li.textContent=`${pkg.text(g.label)} · ${label(g.earned?'goal.done':g.supplied?'goal.supplied':'goal.open')} · ${label(g.optional?'goal.optional':'goal.required')}`;
      dl.append(li);
    }
    for(const r of data.rewards){const li=document.createElement('li');li.textContent=`${label('reward')}: ${pkg.text(r.label)}`;dl.append(li);}
    list.append(dl);backButton();first();
  }
  function note(value){const p=document.createElement('p');p.textContent=value;list.append(p);return p;}
  function play(action){
    if(!commands.canAct())return;
    Promise.resolve(commands.resume()).then(action).catch(error=>commands.report(diagnostic(error)));
  }
  function bag(){
    page(label('inventory'),'inventory');const rows=commands.inventory();
    if(!rows.length)note(label('bag.empty'));
    for(const row of rows)add(`${pkg.text(row.name)} × ${row.count}`,()=>item(row),row.slot);
    backButton();first();
  }
  function item(row){
    page(pkg.text(row.name),'item');container.dataset.item=row.slot;goBack=bag;note(pkg.text(row.description));
    if(row.action)add(label('bag.inspect'),()=>play(()=>commands.use(row.slot,'inspect')),'inspect').disabled=!commands.canAct();
    for(const t of row.targets)add(pkg.text(t.label),()=>play(()=>commands.verb(t.target,t.verb)),`${t.target}/${t.verb}`).disabled=!commands.canAct();
    if(commands.inventory().length>1 || row.count>1)add(label('bag.combine'),()=>{
      page(label('bag.combine'),'combine');container.dataset.item=row.slot;goBack=()=>item(row);
      for(const other of commands.inventory().filter(i=>i.slot!==row.slot||i.count>=2)){
        const recipes=row.recipes.filter(r=>r.slot===other.slot);
        if(!recipes.length)add(pkg.text(other.name),()=>{info.textContent=label('bag.noMatch');},other.slot);
        for(const r of recipes)add(`${pkg.text(other.name)} · ${pkg.text(r.label)}`,()=>play(()=>commands.use(row.slot,r.n)),`recipe/${r.n}`).disabled=!commands.canAct();
      }
      backButton(goBack);first();
    },'combine');
    backButton(bag);first();
  }
  function hintList(){
    page(label('hints'),'hints');
    for(const p of commands.hints())add(pkg.text(p.title),()=>{
      page(pkg.text(p.title),'hint');goBack=hintList;
      let n=0;const line=note(pkg.text(p.hints[n]));
      if(p.hints.length>1){const more=add(label('hint.more'),()=>{line.textContent=pkg.text(p.hints[++n]);more.disabled=n===p.hints.length-1;},'more');}
      backButton(goBack);first();
    },p.ref);
    backButton();first();
  }
  async function slots(){
    const records=await commands.slots();if(!live)return;
    page(label('saves'),'slots');
    for(const slot of records)add(`${pkg.text(slot.label)} · ${label(slot.occupied?'slot.used':'slot.empty')}`,()=>{
      const back=()=>run(slots);page(pkg.text(slot.label),'slot');goBack=back;
      const done=async(work,msg)=>{await work();await slots();if(live)note(label(msg));};
      if(commands.save){
        const save=()=>done(()=>commands.save(slot.id,slot.version),'save.done');
        add(label('save.write'),()=>slot.occupied?confirm(label('save.write'),save,{notice:'save.replace',accept:'save.write',back}):run(save),'save')
          .disabled=!commands.canAct();
      }
      if(slot.occupied){
        const load=()=>commands.load(slot.id,slot.version);
        add(label('save.load'),()=>commands.resume?confirm(label('save.load'),load,{notice:'save.restore',accept:'save.load',back}):run(load),'load')
          .disabled=commands.canAct?.()===false;
        add(label('save.erase'),()=>confirm(label('save.erase'),()=>done(()=>commands.erase(slot.id,slot.version),'save.deleted'),
           {notice:'save.remove',accept:'save.erase',back}),'erase');
      }
      backButton(back);first();
    },slot.id);
    backButton();first();
  }
  function audio(){
      page(label('audio'),'audio');const l=document.createElement('label'),range=part(document.createElement('input'),'volume');
      l.textContent=label('volume');range.type='range';range.min='0';range.max='100';range.value=Math.round(commands.volume()*100);
      range.oninput=()=>commands.setVolume(Number(range.value)/100);
      l.append(range);list.append(l);
      add(label('mute'),()=>{range.value='0';range.oninput();},'mute');
      backButton();range.focus();
  }
  function languages(){
      page(label('language'),'language');
      for(const tag of Object.keys(pkg.manifest.locales.files)){
        const b=add(new Intl.DisplayNames([tag],{type:'language'}).of(tag),()=>run(()=>commands.language(tag)),tag);
        b.lang=tag;b.disabled=tag===pkg.language||!commands.canTranslate();
      }
      backButton();first();
  }
  function actions(){
      page(label('actions'),'actions');
      for (const a of commands.actions) add(a.label,a.invoke,a.id).disabled=!a.enabled;
      backButton();first();
  }
  const verbTargets=()=>commands.targets?.().filter(t=>t.visible&&t.verbs.some(v=>!v.using))??[];
  function verbs(){
    page(label('context.actions'),'verbs');
    for(const t of verbTargets())for(const v of t.verbs.filter(v=>!v.using))
      add(pkg.text(v.label),()=>play(()=>commands.verb(t.id,v.id)),`${t.id}/${v.id}`).disabled=!t.enabled||!v.enabled||!commands.canAct();
    backButton();first();
  }
  function builtin(id){
    switch(id){
      case 'start':return !commands.resume && (()=>run(()=>commands.select(pkg.game.entryChapter)));
      case 'resume':return commands.resume;
      case 'menu':return commands.resume && root;
      case 'saves':return commands.slots && (()=>run(slots));
      case 'audio':return minor>=6 && commands.volume && audio;
      case 'language':return minor>=6 && commands.language && Object.keys(pkg.manifest.locales.files).length>1 && languages;
      case 'actions':return commands.actions?.length && actions;
      case 'verbs':return minor>=5 && verbTargets().length && verbs;
      case 'chapters':return ()=>run(chapters);
      case 'objectives':{
        const p=commands.progress?.();return p&&(p.objectives.length||p.rewards.length)&&objectives;
      }
      case 'inventory':return commands.inventory && bag;
      case 'hints':return commands.hints?.().length && hintList;
      case 'restart':return commands.restart && (()=>{
        if(modern&&commands.progress().status==='completed')confirm(label('replay'),commands.restart,{notice:'replay.notice',accept:'replay'});
        else confirm(label('restart'),commands.restart);
      });
      case 'fullscreen':return document.fullscreenEnabled && (()=>run(async()=>{
        if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();
        if(live)returnTo();
      }));
    }
  }
  const commandName=id=>label(id==='fullscreen'&&document.fullscreenElement?'windowed':id==='verbs'?'context.actions':id==='menu'?'open':id);
  const opensDrawer=id=>homeCard&&id&&pages[id]?.presentation==='overlay';
  function navigate(id,back,event){
    if(!opensDrawer(id)){authored(id,back);return;}
    drawer??=titleDrawer(container.parentElement,(dialog,entryPage,closeDrawer)=>
      populateMenu(dialog,pkg,label,commands,{entryPage,closeDrawer}));
    drawer.open(id,event.currentTarget);
  }
  function binding(id,back){
    const b=buttons[id],flags=commands.guiButton?.(id)??{visible:!b.chapter&&!b.visibleWhen,enabled:!b.enabledWhen};
    if(!flags.visible)return;
    const invoke=b.command?builtin(b.command):b.page?e=>navigate(b.page,back,e):
      commands.guiAction&&(()=>play(()=>commands.guiAction(id)));
    if(!invoke)return;
    return {name:b.label?pkg.text(b.label):commandName(b.command),enabled:flags.enabled&&(!b.action||commands.canAct()),
      invoke(e){returnTo=back;invoke(e);}};
  }
  function authored(id,back){
    const p=pages[id],here=()=>authored(id,back),top=id==='home'||id==='pause';
    const title=p.title?pkg.text(p.title):id==='home'?homeTitle():id==='pause'?label('paused'):id;
    page(title,top?'root':id);container.dataset.page=id;returnTo=here;
    for(const key of p.buttons){
      const def=binding(key,here);if(!def)continue;
      const el=decorate(add(def.name,def.invoke,key),key,buttons[key],commands.icon);el.disabled=!def.enabled;
      if(opensDrawer(buttons[key].page)){el.setAttribute('aria-haspopup','dialog');el.setAttribute('aria-expanded','false');}
    }
    if(!top&&id!==entryPage)backButton(back);
    first();
  }
  const homeTitle=()=>pkg.game.title?pkg.text(pkg.game.title):label('title');
  function root() {
    returnTo=root;
    const id=commands.resume?'pause':'home';
    if(pages[id]){authored(id,root);return;}
    page(commands.resume?label('paused'):homeTitle(),'root');
    for(const key of [commands.resume?'resume':'start','saves','audio','language','actions','verbs',...items]){
      const fn=builtin(key);if(fn)add(commandName(key),fn,key).dataset.command=key;
    }
    first();
  }
  if(entryPage)authored(entryPage,closeDrawer);else root();
  function homeKey(e){if(e.key==='Escape'&&!pending&&screen!=='root'){e.preventDefault();goBack();}}
  if(homeCard)container.addEventListener('keydown',homeKey);
  return {
    openButton(id){
      const def=binding(id,root);if(!def?.enabled)return false;def.invoke();return true;
    },
    chapters:()=>run(chapters),
    next:ref=>select(ref,label('next.chapter')),
    back() { if (pending)return; if (screen!=='root') goBack(); else commands.resume?.(); },
    dispose() {live=false;drawer?.dispose();container.removeEventListener('keydown',homeKey);}
  };
}
