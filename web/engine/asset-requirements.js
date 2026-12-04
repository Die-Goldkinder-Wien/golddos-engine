import {calls} from './story-content.js';

/** Production handoff for one chapter. Uses the same scene dependencies as play, including indirect events/views. */
export async function collectRequirements(chapter,prepare,registry,guiImages=[]){
  const rows=new Map();
  for(const sceneRef of chapter.scenes){
    const {scene,location,library,media}=await prepare(chapter,sceneRef);
    function use(id,source,role,details={}){
      if(!id)return;
      if(!rows.has(id)){
        const {category,production={}}=registry[id], asset=media.get(id);
        rows.set(id,{id,category,mandatory:!production.optional,description:production.description??null,
          status:production.status??(asset.path?'assigned':'planned'),
          resolution:asset.unavailable?'unavailable':asset.placeholder?'placeholder':'file',path:asset.path??null,uses:[]});
      }
      rows.get(id).uses.push({scene:sceneRef,source,role,...details});
    }
    use(location.background,scene.location,'background',{width:location.width,height:location.height});
    for(const id of guiImages)use(id,chapter.id,'gui-image');
    for(const m of media.values())if(m.category==='font')use(m.id,chapter.id,'hud-typeface');
    if(scene.walker)use(scene.walker.asset,sceneRef,'walker',{width:scene.walker.width,height:scene.walker.height});
    function clip(ref,source,state){
      for(const [frame,f] of library.get(ref).frames.entries()){
        const spec={animation:ref,state,frame,ms:f.ms};
        use(f.asset,source,'frame',{...spec,...(f.rect&&{rect:f.rect})});
        for(const p of f.parts??[])use(p.asset,source,'cutout',{...spec,width:p.width,height:p.height});
      }
    }
    for(const l of location.layers??[]){
      const source=`${scene.location}/${l.id}`;
      use(l.asset,source,'layer',{width:l.width,height:l.height});if(l.animation)clip(l.animation,source,'ambient');
    }
    for(const o of scene.objects){
      const source=`${sceneRef}/${o.id}`;
      use(o.asset,source,o.model?'alternative':'object',{width:o.width,height:o.height});
      use(o.model?.asset,source,'model');
      for(const [state,ref] of Object.entries(o.sprite?.states??{}))clip(ref,source,state);
    }
    for(const [ref,doc] of library){
      for(const [c,,p] of calls(doc,{chapter:`chapter:${chapter.id}`,scene:sceneRef}))if(c.type==='core:sound')use(c.params.asset,`${ref}${p}`,'cue');
      for(const [id,p] of Object.entries(doc.pages??{})){
        use(p.image,`${ref}/${id}`,'view-image');use(p.model?.asset,`${ref}/${id}`,'view-model');
      }
    }
  }
  return [...rows.values()].sort((a,b)=>a.id<b.id?-1:1);
}
