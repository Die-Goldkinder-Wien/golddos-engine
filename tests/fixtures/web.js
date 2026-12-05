import {fixture,edit} from './package.js';

// Two languages and one pixel. Icons and sharing art are not scene dependencies.
export function webFixture(){
  const files=fixture('1.10.0');
  edit(files,'game.json',g=>{g.title='game.title';g.web={
    tabTitle:'web.tab',description:'web.description',favicon:'asset:icon',appleTouchIcon:'asset:touch',
    share:{title:'web.share.title',description:'web.share.description',image:'asset:card',imageAlt:'web.share.alt'}
  };});
  edit(files,'locales/en.json',t=>Object.assign(t,{
    'game.title':'Title in English','web.tab':'English tab','web.description':'Short EN',
    'web.share.title':'Share EN','web.share.description':'Teaser EN','web.share.alt':'One pixel'
  }));
  files.set('locales/de.json',files.get('locales/en.json'));
  edit(files,'locales/de.json',t=>Object.assign(t,{
    'scene.a':'Szene A','scene.b':'Szene B','button.switch':'Aktivieren',
    'game.title':'Titel & Test','web.tab':'Tab <A> & "B"','web.description':'Kurz & knapp',
    'web.share.title':'Vorschau „A“ & B','web.share.description':`Text <B> & "C" und 'D'`,
    'web.share.alt':'Ein Pixel & sein Hintergrund'
  }));
  // Deliberately put the default language last in the files map.
  edit(files,'manifest.json',m=>{m.locales={default:'de',files:{en:'locales/en.json',de:'locales/de.json'},required:['en','de']};});
  const variants=(...paths)=>paths.map(([path,language])=>({path,...(language&&{language})}));
  const images={
    icon:variants(['icons/en.png','en'],['icons/de.png','de']),
    touch:variants(['icons/touch.png']),
    card:variants(['cards/en/pixel.png','en'],['cards/de/pixel.png','de'])
  };
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4PzMUAASIAe7PxTGlAAAAAElFTkSuQmCC','base64');
  edit(files,'assets.json',registry=>{
    for(const [id,variants] of Object.entries(images)){
      registry[`asset:${id}`]={category:'image',variants};
      for(const {path} of variants)files.set(path,png);
    }
  });
  return files;
}
