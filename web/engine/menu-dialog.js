import {part} from './gui-elements.js';

/** Both menu surfaces stay native modals until the content's exit transition finishes. */
export function menuDialog(dialog,onClosed){
  let pending;
  dialog.dataset.state='closed';
  function finish(restoreFocus=true){
    const job=pending;pending=undefined;
    if(job)clearTimeout(job.timeout);
    dialog.dataset.state='closed';
    if(dialog.open)dialog.close();
    try{onClosed(restoreFocus);}finally{job?.resolve();}
  }
  function close(){
    if(pending)return pending.promise;
    if(!dialog.open)return;
    dialog.dataset.state='closing';
    dialog.getBoundingClientRect();
    const animations=dialog.getAnimations().filter(a=>Number.isFinite(a.effect?.getComputedTiming().endTime));
    if(!animations.length){finish();return;}
    let resolve;const promise=new Promise(ok=>{resolve=ok;});
    const job={promise,resolve};
    const done=()=>{if(pending===job)finish();};
    pending=job;job.timeout=setTimeout(done,1000);
    Promise.allSettled(animations.map(a=>a.finished)).then(done);
    return promise;
  }
  // Keep the focused control in the modal during its exit. Ignore repeated
  // keyboard/pointer activation rather than making the entire dialog inert.
  const guard=e=>{if(dialog.dataset.state==='closing'){e.preventDefault();e.stopImmediatePropagation();}};
  for(const name of ['keydown','click','pointerdown'])dialog.addEventListener(name,guard,true);
  return {close,finish,open(render){
    dialog.dataset.state='opening';dialog.showModal();render();
    dialog.getBoundingClientRect();dialog.dataset.state='open';
  }};
}

/** A title screen owns one drawer, alongside (never inside) its existing card. */
export function titleDrawer(host,render){
  const dialog=part(document.createElement('dialog'),'menu');
  dialog.className='menu-panel';
  let opener,menu,pressedOutside=false;
  const modal=menuDialog(dialog,restore=>{
    menu?.dispose();menu=undefined;dialog.replaceChildren();
    opener?.setAttribute('aria-expanded','false');
    if(restore&&opener?.isConnected)opener.focus({preventScroll:true});
    opener=undefined;pressedOutside=false;
  });
  function outside(e){
    if(e.target!==dialog)return false; // A backdrop event is retargeted to its dialog.
    const r=dialog.getBoundingClientRect();
    return e.clientX<r.left||e.clientX>=r.right||e.clientY<r.top||e.clientY>=r.bottom;
  }
  dialog.onpointerdown=e=>{
    pressedOutside=e.isPrimary&&e.button===0&&outside(e);
    if(pressedOutside)e.preventDefault(); // keep focus on the current control
  };
  dialog.onpointercancel=()=>{pressedOutside=false;};
  dialog.onclick=e=>{
    const dismiss=pressedOutside&&outside(e);pressedOutside=false;
    if(!dismiss)return;
    // Dismiss on the completed click, never on pointerdown/up: a touch's
    // compatibility click must still hit the modal, not the Start button.
    e.preventDefault();e.stopPropagation();modal.close();
  };
  dialog.oncancel=e=>{e.preventDefault();modal.close();};
  dialog.onkeydown=e=>{
    if(e.key!=='Tab'||e.altKey||e.ctrlKey||e.metaKey)return;
    const stops=[...dialog.querySelectorAll('button:enabled,input:enabled')].filter(el=>el.tabIndex>=0&&
      !el.closest('[inert]')&&el.getClientRects().length&&getComputedStyle(el).visibility==='visible');
    const index=stops.indexOf(document.activeElement);
    if(index<0||(e.shiftKey?index===0:index===stops.length-1)){
      e.preventDefault();((e.shiftKey?stops.at(-1):stops[0])??dialog).focus({preventScroll:true});
    }
  };
  return {
    open(id,trigger){
      if(dialog.open)return;
      if(!dialog.isConnected)host.append(dialog);
      opener=trigger;opener.setAttribute('aria-expanded','true');
      try{modal.open(()=>{menu=render(dialog,id,modal.close);});}
      catch(error){modal.finish();throw error;}
    },
    dispose(){modal.finish(false);dialog.remove();}
  };
}
