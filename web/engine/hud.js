import { button, populateMenu, theme } from './menu.js';
import { diagnostic } from './diagnostics.js';

/** Presentation owns layout and focus. Runtime owns suspension, state and chapter access. */
export function configureHud(panel,title,canvas,controls,status,pkg,label,onError) {
  const config=pkg.game.hud ?? {};
  const dialogue=document.createElement('dialog'), menu=document.createElement('dialog');
  const toolbar=document.createElement('header'), media=matchMedia('(max-width: 700px), (max-height: 480px)');
  const opener=button(label('open'),open), icon=config.menu?.icon;
  const skip=button(label('skip.presentation'),()=>commands?.skip());skip.hidden=true;
  const finish=document.createElement('section'), outcome=document.createElement('strong'), reward=document.createElement('span');
  outcome.setAttribute('aria-live','polite');
  const next=button(label('next.chapter'),()=>open('next')), chapters=button(label('chapters'),()=>open('chapters'));
  finish.className='chapter-finish';finish.hidden=true;finish.append(outcome,reward,next,chapters);
  if(icon) opener.textContent=`${icon} ${label('open')}`;
  opener.setAttribute('aria-label',label('open')); opener.setAttribute('aria-haspopup','dialog');
  const listeners=new AbortController();
  let commands,actions,layout,release,page,returnFocus,nextRef,locked=false;
  theme(panel,config); panel.className='game-hud';
  dialogue.className='dialogue-panel';menu.className='menu-panel';toolbar.className='hud-header';
  toolbar.append(opener,skip);panel.append(toolbar,title,canvas,controls,status,finish,dialogue,menu);
  function arrange() {
    layout={ mode:'flow',title:'above',controls:config.controls ?? 'below',status:'below',menuSide:'end',dialogue:config.dialogue ?? 'below',
      ...config.layout,...(media.matches ? config.compactLayout : {}) };
    panel.dataset.layout=layout.mode;
    const parent=layout.title==='below' ? panel : toolbar;
    if(title.parentElement!==parent)parent.append(title);
    title.hidden=layout.title==='hidden'; title.style.order=layout.title==='below'?'6':'0';
    controls.style.order=layout.controls==='above'?'2':layout.mode==='overlay'?'9':'5';
    status.style.order=layout.status==='above'?'3':'7';
    controls.hidden=layout.controls==='menu' || !!(locked && layout.hideControlsWhenBusy);
    toolbar.dataset.side=layout.menuSide;dialogue.dataset.position=layout.dialogue;
  }
  function resume() {
    page?.dispose(); page=undefined;
    if(menu.open)menu.close();
    release?.();release=undefined;
    if(returnFocus?.isConnected && !returnFocus.disabled) returnFocus.focus({preventScroll:true});
    returnFocus=undefined;
  }
  function open(screen) {
    if(!commands || menu.open)return;
    try {
      const available=layout.controls==='menu' ? actions() : [];
      returnFocus=document.activeElement; release=commands.suspend();
      menu.showModal();
      page=populateMenu(menu,pkg,label,{...commands,actions:available.map(a=>({...a,invoke(){resume();a.invoke();}})),resume,report:onError});
      if(screen==='chapters')page.chapters();
      if(screen==='next')page.next(nextRef);
    } catch(error) {resume();onError(diagnostic(error));}
  }
  menu.oncancel=e=>{e.preventDefault();page?.back();};
  arrange();
  return {
    connect(api,getActions) {
      commands=api;actions=getActions;
      media.addEventListener('change',arrange,{signal:listeners.signal});
      window.addEventListener('keydown',e=>{
        // Native dialog cancel handles Escape on the topmost dialog.
        if(e.defaultPrevented || e.repeat || e.altKey || e.ctrlKey || e.metaKey)return;
        if(e.key.toLowerCase()==='p' || (e.key==='Escape' && !panel.querySelector('dialog[open]'))){
          e.preventDefault();if(menu.open)page?.back();else open();
        }
      },{signal:listeners.signal});
    },
    update(state) {
      locked=state.locked;skip.hidden=!state.skippable;arrange();
      finish.hidden=!(state.progression && state.completed);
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
      const speaker=document.createElement('strong'),text=document.createElement('p'),choices=document.createElement('div');
      speaker.textContent=line.speaker;text.textContent=line.text;
      dialogue.setAttribute('aria-label',line.speaker);text.id='active-dialogue-line';dialogue.setAttribute('aria-describedby',text.id);
      if(line.choices.length) for(const c of line.choices)choices.append(button(c.label,()=>respond(c.id)));
      else choices.append(button(pkg.text('engine.next'),()=>respond(null)));
      choices.append(button(pkg.text('engine.cancel'),cancel),button(label('open'),open));
      dialogue.oncancel=e=>{e.preventDefault();cancel();};
      dialogue.replaceChildren(speaker,text,choices);dialogue.showModal();choices.firstElementChild.focus({preventScroll:true});
    },
    dispose() {
      listeners.abort();page?.dispose();if(menu.open)menu.close();if(dialogue.open)dialogue.close();
      release?.();commands=undefined;
    }
  };
}
