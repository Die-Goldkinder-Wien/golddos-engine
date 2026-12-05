import {requireThat} from './diagnostics.js';

/** Project the active language, without loading images or knowing the deployment URL. */
export function webMetadata(game,{at,text,image}){
  const web=game.web??{},share=web.share??{};
  const label=(key,pointer)=>{
    if(key===undefined)return undefined;
    const source=at(pointer),value=text(key,source);
    requireThat(value.trim().length>0,'WEB.TEXT','Expected non-empty localised web metadata.',source);
    return value;
  };
  const picture=(ref,pointer)=>{
    if(ref!==undefined)image(ref,at(pointer));
    return ref;
  };
  const gameTitle=game.title===undefined?undefined:text(game.title,at('/title'));
  const title=gameTitle?.trim()?gameTitle:'GoldDOS Engine';
  const description=label(web.description,'/web/description');
  return Object.freeze({
    tabTitle:label(web.tabTitle,'/web/tabTitle')??title,description,
    favicon:picture(web.favicon,'/web/favicon'),appleTouchIcon:picture(web.appleTouchIcon,'/web/appleTouchIcon'),
    shareTitle:label(share.title,'/web/share/title')??title,
    shareDescription:label(share.description,'/web/share/description')??description,
    shareImage:picture(share.image,'/web/share/image'),shareImageAlt:label(share.imageAlt,'/web/share/imageAlt')
  });
}

/** Website-only images are checked during preflight, not downloaded as scene media during play. */
export async function webPublication(pkg){
  const m=pkg.webMetadata;
  const path=async ref=>ref===undefined?undefined:(await pkg.resolveAsset(ref)).path;
  const [favicon,appleTouchIcon,shareImage]=await Promise.all([path(m.favicon),path(m.appleTouchIcon),path(m.shareImage)]);
  return {...m,language:pkg.language,favicon,appleTouchIcon,shareImage};
}
