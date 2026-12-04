import {requireThat} from './diagnostics.js';
import {guidance,targets} from './interactions.js';

const builtInPages=new Set(['root','confirm','chapters','objectives','inventory','item','combine','hints','hint','slots','slot','audio','language','actions','verbs']);

export function applies(b,chapter,scene){
  return (!b.chapter||b.chapter===chapter)&&(!b.scene||b.scene===scene);
}

/** Validate the public IDs while the game is being loaded, not on the first click. */
export function checkGui(game,{at,text,link,image}){
  const {buttons={},shortcuts=[],menu={}}=game.hud??{},pages=menu.pages??{};
  const ids=(list,path)=>list.forEach((id,i)=>requireThat(Object.hasOwn(buttons,id),'HUD.BUTTON',`Unknown GUI button ${id}.`,at(`${path}/${i}`)));
  ids(shortcuts,'/hud/shortcuts');
  for(const [i,id] of shortcuts.entries())requireThat(!['start','resume'].includes(buttons[id].command),'HUD.SHORTCUT',
    'Start and Resume belong to menu pages; use menu for a scene shortcut.',at(`/hud/shortcuts/${i}`));
  for(const [id,b] of Object.entries(buttons)){
    const p=`/hud/buttons/${id}`;
    if(b.label)text(b.label,at(`${p}/label`));
    if(b.icon)image(b.icon,at(`${p}/icon`));
    if(b.chapter){
      link(b.chapter,'chapter',`${p}/chapter`);
      requireThat(game.chapters.includes(b.chapter),'REF.MEMBERSHIP','Button chapter is not in this game.',at(`${p}/chapter`));
    }
    if(b.scene)link(b.scene,'scene',`${p}/scene`);
    if(b.page)requireThat(Object.hasOwn(pages,b.page)&&!['home','pause'].includes(b.page),'HUD.PAGE','Expected a custom submenu.',at(`${p}/page`));
  }
  for(const [id,p] of Object.entries(pages)){
    requireThat(!builtInPages.has(id),'HUD.PAGE','This page ID is reserved by the Engine.',at(`/hud/menu/pages/${id}`));
    ids(p.buttons,`/hud/menu/pages/${id}/buttons`);
    if(p.title)text(p.title,at(`/hud/menu/pages/${id}/title`));
    if(id==='home'||id==='pause'){
      requireThat(!p.presentation,'HUD.PAGE','Only submenus may open as overlays.',at(`/hud/menu/pages/${id}/presentation`));
      const required=id==='home'?'start':'resume';
      requireThat(p.buttons.some(key=>{
        const b=buttons[key];return b.command===required&&!b.chapter&&!b.visibleWhen&&!b.enabledWhen;
      }),'HUD.EXIT',`Provide an unconditional ${required} button.`,at(`/hud/menu/pages/${id}/buttons`));
    }
  }
  const visited=new Set(),stack=new Set();
  function visit(id){
    if(visited.has(id))return;
    stack.add(id);
    for(const key of pages[id].buttons){
      const to=buttons[key].page;if(!to)continue;
      requireThat(!stack.has(to),'HUD.CYCLE','Submenu cycle. Back navigation is supplied by the Engine.',at(`/hud/buttons/${key}/page`));
      visit(to);
    }
    stack.delete(id);visited.add(id);
  }
  for(const id of Object.keys(pages))visit(id);
}

export function guiButton(ctx,id,hasSlots){
  const defs=ctx.pkg.game.hud?.buttons;
  if(!defs||!Object.hasOwn(defs,id))return;
  const b=defs[id];
  if(!applies(b,ctx.attempt.chapter,ctx.scene)||!ctx.state.allows(b.visibleWhen))return {visible:false,enabled:false};
  // Availability of scene commands is shared by shortcuts and menu entries.
  let visible=true;
  switch(b.command){
    case 'start':visible=false;break;
    case 'saves':visible=hasSlots;break;
    case 'hints':visible=guidance(ctx).length>0;break;
    case 'objectives':visible=!!(ctx.state.objectives().length||ctx.attempt.book.rewards(ctx.attempt.chapter).length);break;
    case 'verbs':visible=targets(ctx).some(t=>t.visible&&t.verbs.some(v=>!v.using));break;
    case 'actions':visible=ctx.prepared.scene.objects.some(o=>ctx.state.allows(o.visibleWhen));break;
    case 'language':visible=Object.keys(ctx.pkg.manifest.locales.files).length>1;break;
  }
  return {visible,enabled:visible&&ctx.state.allows(b.enabledWhen)};
}

export function guiState(ctx,hasSlots){
  const hud=ctx.pkg.game.hud??{};
  return {
    buttons:Object.fromEntries(Object.keys(hud.buttons??{}).map(id=>[id,guiButton(ctx,id,hasSlots)])),
    components:Object.fromEntries(Object.entries(hud.components??{}).map(([id,c])=>[id,c.visible!==false&&ctx.state.allows(c.visibleWhen)]))
  };
}
