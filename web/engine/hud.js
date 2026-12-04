import { button, populateMenu, theme } from './menu.js';
import { diagnostic } from './diagnostics.js';
import {part,decorate} from './gui-elements.js';

/** Presentation owns layout and focus. Runtime owns suspension, state and chapter access. */
export function configureHud(panel,title,canvas,controls,status,pkg,label,onError,iconURL) {
  const config=pkg.game.hud ?? {};
  const dialogue=document.createElement('dialog'), menu=document.createElement('dialog');
  const toolbar=document.createElement('header'), media=matchMedia('(max-width: 700px), (max-height: 480px)');
  const opener=part(button(label('open'),e=>open(undefined,e.currentTarget),'menu-toggle'),'menu-toggle'), icon=config.menu?.icon;
  const skip=button(label('skip.presentation'),()=>commands?.skip(),'skip');skip.hidden=true;
  const shortcuts=part(document.createElement('div'),'shortcuts'),quick=new Map();
  for(const id of config.shortcuts??[]){
    const b=config.buttons[id],name=b.label?pkg.text(b.label):label(b.command==='menu'?'open':b.command==='verbs'?'context.actions':b.command);
    const el=decorate(button(name,e=>{
      if(b.action)Promise.resolve().then(()=>commands.guiAction(id)).catch(e=>onError(diagnostic(e)));
      else open(b.command==='menu'?undefined:{button:id},e.currentTarget);
    }),id,b,iconURL);
    if(!b.action)el.setAttribute('aria-haspopup','dialog');
    if(b.command==='menu')el.setAttribute('aria-expanded','false');
    quick.set(id,el);shortcuts.append(el);
  }
  const finish=document.createElement('section'), outcome=document.createElement('strong'), reward=document.createElement('span');
  outcome.setAttribute('aria-live','polite');
  const next=button(label('next.chapter'),e=>open('next',e.currentTarget),'next-chapter'), chapters=button(label('chapters'),e=>open('chapters',e.currentTarget),'chapters');
  finish.className='chapter-finish';finish.hidden=true;finish.append(outcome,reward,next,chapters);
  if(icon) opener.textContent=`${icon} ${label('open')}`;
  opener.setAttribute('aria-label',label('open')); opener.setAttribute('aria-haspopup','dialog');opener.setAttribute('aria-expanded','false');
  const listeners=new AbortController();
  let commands,actions,layout,release,page,returnFocus,nextRef,locked=false,shown={},closing,cancelClose;
  theme(panel,config); panel.className='game-hud gd-ui';part(panel,'scene');
  part(toolbar,'toolbar');part(title,'scene-title');part(canvas,'viewport');part(controls,'actions');part(status,'status');
  part(dialogue,'dialogue');part(menu,'menu');part(finish,'completion');
  menu.dataset.state='closed';
  dialogue.className='dialogue-panel';menu.className='menu-panel';toolbar.className='hud-header';
  toolbar.append(opener,skip);panel.append(toolbar,title,canvas,controls,status,finish,dialogue,menu);
  if(quick.size)panel.append(shortcuts);
  function arrange() {
    layout={ mode:'flow',title:'above',controls:config.controls ?? 'below',status:'below',menuSide:'end',dialogue:config.dialogue ?? 'below',
      ...config.layout,...(media.matches ? config.compactLayout : {}) };
    panel.dataset.layout=layout.mode;
    const parent=layout.title==='below' ? panel : toolbar;
    if(title.parentElement!==parent)parent.append(title);
    title.hidden=layout.title==='hidden'||shown.title===false;title.style.setProperty('--gd-config-order',layout.title==='below'?'6':'0');
    controls.style.setProperty('--gd-config-order',layout.controls==='above'?'2':layout.mode==='overlay'?'9':'5');
    status.style.setProperty('--gd-config-order',layout.status==='above'?'3':'7');
    controls.hidden=layout.controls==='menu'||shown.actions===false||!!(locked&&layout.hideControlsWhenBusy);
    status.hidden=shown.status===false;
    toolbar.dataset.side=layout.menuSide;dialogue.dataset.position=layout.dialogue;
  }
  function expanded(value){
    opener.setAttribute('aria-expanded',value);
    for(const el of quick.values())if(el.dataset.command==='menu')el.setAttribute('aria-expanded',value);
  }
  function finishClose(restoreFocus=true) {
    cancelClose?.();cancelClose=undefined;closing=undefined;
    page?.dispose();page=undefined;menu.dataset.state='closed';
    expanded('false');
    if(menu.open)menu.close();
    release?.();release=undefined;
    if(restoreFocus&&returnFocus?.isConnected&&!returnFocus.disabled&&!returnFocus.hidden)returnFocus.focus({preventScroll:true});
    returnFocus=undefined;
  }
  function resume(){
    if(closing)return closing;
    if(!menu.open)return;
    menu.dataset.state='closing';menu.inert=true;menu.getBoundingClientRect();
    const animations=menu.getAnimations().filter(a=>Number.isFinite(a.effect?.getComputedTiming().endTime));
    if(!animations.length){finishClose();return;}
    closing=new Promise(resolve=>{
      const task=()=>{finishClose();resolve();};
      const timeout=setTimeout(task,1000);
      let active=true;cancelClose=()=>{clearTimeout(timeout);active=false;resolve();};
      Promise.allSettled(animations.map(a=>a.finished)).then(()=>{if(active)task();});
    });
    return closing;
  }
  function open(screen,origin=document.activeElement) {
    if(!commands || menu.open)return;
    try {
      const available=layout.controls==='menu'||shown.actions===false||Object.values(config.buttons??{}).some(b=>b.command==='actions') ? actions() : [];
      returnFocus=origin;release=commands.suspend();
      menu.inert=false;menu.dataset.state='opening';expanded('true');
      menu.showModal();
      page=populateMenu(menu,pkg,label,{...commands,icon:iconURL,actions:available.map(a=>({...a,async invoke(){await resume();if(commands)a.invoke();}})),resume,report:onError});
      menu.getBoundingClientRect();menu.dataset.state='open';
      if(screen==='chapters')page.chapters();
      if(screen==='next')page.next(nextRef);
      if(screen?.button&&!page.openButton(screen.button))onError({code:'ACTION.UNAVAILABLE',message:label('action.unavailable')});
    } catch(error) {finishClose();onError(diagnostic(error));}
  }
  menu.oncancel=e=>{e.preventDefault();if(!closing)page?.back();};
  arrange();
  return {
    connect(api,getActions) {
      commands=api;actions=getActions;
      media.addEventListener('change',arrange,{signal:listeners.signal});
      window.addEventListener('keydown',e=>{
        // Native dialog cancel handles Escape on the topmost dialog.
        if(e.defaultPrevented || e.repeat || e.altKey || e.ctrlKey || e.metaKey)return;
        if(closing || (e.key.toLowerCase()==='p'&&e.target.closest?.('input,textarea,[contenteditable=true]')))return;
        if(e.key.toLowerCase()==='p' || (e.key==='Escape' && !panel.querySelector('dialog[open]'))){
          e.preventDefault();if(menu.open)page?.back();else open();
        }
      },{signal:listeners.signal});
    },
    update(state) {
      locked=state.locked;shown=state.gui?.components??{};skip.hidden=!state.skippable;arrange();
      let alternateMenu=false;
      for(const [id,el] of quick){
        const flags=state.gui.buttons[id],b=config.buttons[id];
        el.hidden=!flags.visible||(b.command==='fullscreen'&&!document.fullscreenEnabled);
        el.disabled=!flags.enabled||state.paused||(!!b.action&&locked);
        if(!el.hidden&&flags.enabled&&config.buttons[id].command==='menu')alternateMenu=true;
      }
      shortcuts.hidden=shown.shortcuts===false||![...quick.values()].some(el=>!el.hidden);
      opener.hidden=shown['menu-toggle']===false&&!shortcuts.hidden&&alternateMenu;
      panel.dataset.paused=String(state.paused);panel.dataset.busy=String(locked);
      finish.hidden=!(state.progression&&state.completed)||shown.completion===false;
      if(!finish.hidden){
        outcome.textContent=pkg.text('engine.completed');
        reward.textContent=state.replay?label('replay.finished'):
          state.rewards.map(r=>`${label('reward')}: ${pkg.text(r.label)}`).join(' · ');
        nextRef=state.nextChapter;next.hidden=!nextRef;next.disabled=chapters.disabled=locked;
      }
    },
    openMenu:open,
    dialogue(line,respond,cancel) {
      if(!line){if(dialogue.open)dialogue.close();dialogue.replaceChildren();return;}
      const speaker=part(document.createElement('strong'),'speaker'),text=part(document.createElement('p'),'line'),choices=part(document.createElement('div'),'dialogue-actions');
      speaker.textContent=line.speaker;text.textContent=line.text;
      dialogue.dataset.id=line.ref;dialogue.dataset.page=line.node;speaker.dataset.id=line.speakerRef;
      dialogue.setAttribute('aria-label',line.speaker);text.id='active-dialogue-line';dialogue.setAttribute('aria-describedby',text.id);
      if(line.choices.length) for(const c of line.choices)choices.append(button(c.label,()=>respond(c.id),c.id));
      else choices.append(button(pkg.text('engine.next'),()=>respond(null),'next'));
      choices.append(button(pkg.text('engine.cancel'),cancel,'cancel'),button(label('open'),e=>open(undefined,e.currentTarget),'menu'));
      dialogue.oncancel=e=>{e.preventDefault();cancel();};
      dialogue.replaceChildren(speaker,text,choices);dialogue.showModal();choices.firstElementChild.focus({preventScroll:true});
    },
    dispose() {
      listeners.abort();finishClose(false);if(dialogue.open)dialogue.close();commands=undefined;
    }
  };
}
