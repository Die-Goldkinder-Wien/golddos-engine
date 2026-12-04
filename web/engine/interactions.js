// Selection, menus and preview inspection use one read-only projection of the current attempt.
export function targets(ctx){
  const {scene}=ctx.prepared,s=ctx.state;
  return scene.objects.map(o=>({
    id:o.id,entity:o.entity??null,label:o.label,visible:s.allows(o.visibleWhen),enabled:s.allows(o.when),
    region:o.region??{x:0,y:0,width:o.width,height:o.height},position:[o.x,o.y],approach:o.approach??null,
    when:o.when??null,verbs:Object.entries(o.verbs??{}).map(([id,v])=>({id,label:v.label,using:v.using,
      enabled:s.allows(v.when)&&(!v.using||s.allows({type:'core:item',params:{slot:v.using}}))}))
  }));
}

export function pack(ctx){
  const {inventory}=ctx.chapter,s=ctx.state;
  if(!inventory)return [];
  const world=targets(ctx).filter(t=>t.enabled&&t.visible);
  return s.items().map(i=>({...i,
    targets:world.flatMap(t=>t.verbs.filter(v=>v.using===i.slot&&v.enabled)
      .map(v=>({target:t.id,verb:v.id,label:v.label}))),
    recipes:(inventory.recipes??[]).flatMap((r,n)=>{
      if(r.a!==i.slot&&r.b!==i.slot)return [];
      const slot=r.a===i.slot?r.b:r.a;
      return s.allows(r.when)&&s.allows({type:'core:item',params:{slot,count:r.a===r.b?2:1}})?[{n,slot,label:r.label}]:[];
    })
  }));
}

export function guidance(ctx){
  return (ctx.chapter.puzzles??[]).filter(ref=>!ctx.state.hasRun(ref)).map(ref=>{
    const p=ctx.prepared.library.get(ref);
    return {ref,title:p.title,hints:(p.hints??[]).filter(h=>ctx.state.allows(h.when)).map(h=>h.text)};
  }).filter(p=>p.hints.length);
}
