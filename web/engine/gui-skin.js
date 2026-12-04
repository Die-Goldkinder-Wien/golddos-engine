import {EngineError} from './diagnostics.js';

// Share one parsed sheet and one set of image URLs across simultaneously
// staged/visible screens of the same package. Only mounted skins enter the cascade.
const skins=new WeakMap();let serial=0;
export async function acquireSkin(pkg){
  if(!pkg.skin&&!pkg.guiImages?.length)return null;
  if(!skins.has(pkg))skins.set(pkg,(async()=>{
    const images=await Promise.all(pkg.guiImages.map(async id=>[id,(await pkg.resolveAsset(id)).blob]));
    const urls=new Map(),scope=`gd-skin-${++serial}`;let sheet;
    try{
      for(const [id,b] of images)if(b)urls.set(id,URL.createObjectURL(b));
      if(pkg.skin){
        sheet=new CSSStyleSheet();
        sheet.replaceSync(pkg.skin.render(scope,urls));
        if(![...sheet.cssRules[0].cssRules].some(r=>r.cssText.startsWith('@scope')))throw Error('Missing CSS scope support.');
      }
      return {scope,sheet,urls,leases:0,mounted:0};
    }catch{for(const u of urls.values())URL.revokeObjectURL(u);throw new EngineError('HUD.STYLESHEET','Cannot prepare the scoped GUI stylesheet.',{file:pkg.game.hud.stylesheet});}
  })().catch(e=>{skins.delete(pkg);throw e;}));
  const rec=await skins.get(pkg);rec.leases++;let mounted=false,disposed=false;
  return {icon:id=>rec.urls.get(id),
    apply(el){
      if(mounted||disposed)return;
      if(!rec.mounted&&rec.sheet)document.adoptedStyleSheets=[...document.adoptedStyleSheets,rec.sheet];
      rec.mounted++;mounted=true;el.dataset.gdSkin=rec.scope;
    },
    dispose(){
      if(disposed)return;disposed=true;
      if(mounted&&!--rec.mounted&&rec.sheet)document.adoptedStyleSheets=document.adoptedStyleSheets.filter(s=>s!==rec.sheet);
      if(!--rec.leases){for(const u of rec.urls.values())URL.revokeObjectURL(u);skins.delete(pkg);}
    }
  };
}
