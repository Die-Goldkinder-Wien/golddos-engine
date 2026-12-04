import {requireThat} from './diagnostics.js';
import {chapterJourney} from './journey.js';
import {createState} from './state.js';
import {sharedWorld,validValue} from './variables.js';

const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const own=(x,k)=>Object.hasOwn(x,k);
const number=x=>Number.isSafeInteger(x)&&x>=0;
const unique=x=>Array.isArray(x)&&new Set(x).size===x.length;
const check=(x,msg)=>requireThat(x,'SAVE.INVALID',msg);
function keys(obj,allowed,required=allowed){
  check(object(obj)&&Object.keys(obj).every(k=>allowed.includes(k))&&required.every(k=>own(obj,k)),'Invalid fields in checkpoint.');
}
function values(defs={},row){
  keys(row,Object.keys(defs));for(const [k,v] of Object.entries(row))validValue(defs[k],v);
  return row;
}

export function snapshot(ctx){
  const current=ctx.attempt,book=current.book,attempts=new Map(book.attempts().map(a=>[a.chapter,a]));
  attempts.set(current.chapter,current);  // the currently displayed completed attempt is still restorable
  const data={format:1,packageId:ctx.pkg.manifest.packageId,schemaSet:ctx.pkg.manifest.schemaSet,revision:ctx.pkg.manifest.revision,
    current:current.chapter,global:book.world.values,sharedItems:book.world.items,records:book.records(),attempts:Object.fromEntries([...attempts].map(([ref,a])=>{
      const visits=Object.fromEntries([...a.visits].map(([s,v])=>[s,{...v}]));
      if(a===current){visits[a.scene].cameraLeft=ctx.view?.cameraLeft?.()??ctx.prepared.cameraLeft;visits[a.scene].walkPosition=ctx.view?.walkPosition?.();}
      return [ref,{scene:a.scene,profile:a.profile,replay:a.replay,visits,state:a.state.snapshot(),...(a.replay&&{global:a.world.values,sharedItems:a.world.items})}];
    }))};
  return JSON.parse(JSON.stringify(data)); // detach from live state; serialise optional fields consistently
}

/** Validate into detached attempts. No active view/state or storage writes until this whole operation succeeds. */
export async function restoreSnapshot(pkg,data,mode){
  keys(data,['format','packageId','schemaSet','revision','current','global','sharedItems','records','attempts']);
  // A presentation-only release can explicitly name a prior state-compatible
  // release. Package identity, format and every state check below still apply.
  const sameRelease=r=>r.schemaSet===data.schemaSet&&r.revision===data.revision;
  requireThat(data.format===1&&data.packageId===pkg.manifest.packageId&&
    (sameRelease(pkg.manifest)||pkg.game.saves?.acceptFrom?.some(sameRelease)),
    'SAVE.INCOMPATIBLE','The save belongs to a different content revision or format.');
  const allowed=pkg.game.chapters;
  check(object(data.records)&&object(data.attempts)&&own(data.attempts,data.current),'Missing active chapter checkpoint.');
  for(const key of [...Object.keys(data.records),...Object.keys(data.attempts)])check(allowed.includes(key),'Unknown chapter in save.');
  async function shared(rows){
    check(Array.isArray(rows),'Invalid shared inventory.');
    const seen=new Set();for(const e of rows){
      keys(e,['slot','earned','state'],['slot','earned']);
      check(own(pkg.game.sharedItems??{},e.slot)&&!seen.has(e.slot)&&number(e.earned)&&e.earned>0,'Invalid shared item.');
      seen.add(e.slot);const item=await pkg.definition(pkg.game.sharedItems[e.slot]);
      check(e.earned<=(item.limit??1)&&(item.states?item.states.includes(e.state):!own(e,'state')),'Invalid shared quantity or state.');
    }
    return rows;
  }
  const book=chapterJourney(sharedWorld(pkg.game.variables,values(pkg.game.variables,data.global),await shared(data.sharedItems)),data.records);
  let current;
  for(const [ref,r] of Object.entries(data.records)){
    const chapter=await pkg.definition(ref);keys(r,['rewards','objectives']);
    const goals=chapter.objectives??{}, rewards=Object.keys(chapter.completion?.rewards??{});
    check(unique(r.rewards)&&r.rewards.length===rewards.length&&r.rewards.every(k=>rewards.includes(k)),'Invalid reward record.');
    check(unique(r.objectives)&&r.objectives.every(k=>own(goals,k))&&Object.entries(goals).every(([k,g])=>g.optional||r.objectives.includes(k)),'Invalid completed objectives.');
  }
  for(const [ref,a] of Object.entries(data.attempts)){
    keys(a,['scene','profile','replay','visits','state','global','sharedItems'],['scene','profile','replay','visits','state']);
    const {chapter,profile,itemDefs}=await pkg.entry(ref,a.profile);
    check(mode!=='production'||chapter.playerAccessible!==false,'Chapter is unavailable to players.');
    check(chapter.scenes.includes(a.scene)&&object(a.visits)&&own(a.visits,a.scene),'Invalid current scene.');
    check(typeof a.replay==='boolean'&&a.replay===own(a,'global')&&(!a.replay||own(data.records,ref)),'Invalid replay checkpoint.');
    const visits=new Map();
    for(const [id,v] of Object.entries(a.visits)){
      check(chapter.scenes.includes(id),'Unknown visited scene.');const scene=await pkg.definition(id);
      keys(v,['count','entry','cameraLeft','walkPosition'],['count','cameraLeft']);
      check(number(v.count)&&v.count>0&&Number.isFinite(v.cameraLeft)&&v.cameraLeft>=0&&(!own(v,'entry')||own(scene.entries??{},v.entry)),'Invalid scene visit.');
      if(own(v,'walkPosition')){
        const p=v.walkPosition,b=scene.walker?.bounds;
        check(b&&Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=b[0]&&p[1]>=b[1]&&p[0]<=b[0]+b[2]&&p[1]<=b[1]+b[3],'Invalid saved actor position.');
      }
      visits.set(id,structuredClone(v));
    }
    const s=a.state;keys(s,['earned','achieved','sequence','locals']);
    check(number(s.sequence)&&unique(s.achieved)&&s.achieved.every(k=>own(chapter.objectives??{},k)),'Invalid objective checkpoint.');
    keys(s.earned,['flags','once','completed','items','pages','values'],['flags','once','completed']);
    check(typeof s.earned.completed==='boolean'&&(!s.earned.completed||own(data.records,ref))&&
      (!own(data.records,ref)||a.replay||s.earned.completed),'Completion and chapter record disagree.');
    check(!s.earned.completed||Object.entries(chapter.objectives??{}).every(([k,g])=>g.optional||s.achieved.includes(k)),'Completed attempt lacks required goals.');
    keys(s.earned.flags,Object.keys(chapter.flags),[]);check(Object.values(s.earned.flags).every(v=>typeof v==='boolean'),'Invalid chapter flag.');
    check(unique(s.earned.once),'Invalid event history.');
    for(const mark of s.earned.once){
      check(typeof mark==='string','Invalid event history marker.');const [id,node,...rest]=mark.split('/');
      check(!rest.length&&own(pkg.manifest.definitions,id),'Unknown history reference.');
      const doc=await pkg.definition(id);
      check(doc.kind==='event'&&!node&&doc.once&&doc.scope!=='scene'||
        doc.kind==='puzzle'&&!node&&chapter.puzzles?.includes(id)||
        doc.kind==='dialogue'&&(!node||own(doc.nodes,node))||
        doc.kind==='scene'&&visits.has(id)&&node?.startsWith('event:')&&own(pkg.manifest.definitions,node)&&
          (await pkg.definition(node)).scope==='scene','Unknown history marker.');
    }
    if(s.earned.pages){
      check(object(s.earned.pages),'Invalid view history.');
      for(const [v,page] of Object.entries(s.earned.pages)){
        const doc=await pkg.definition(v);check(doc.kind==='view'&&doc.restore==='last'&&own(doc.pages,page),'Invalid retained view page.');
      }
    }
    check(object(s.locals),'Invalid scene-local state.');
    for(const [id,locals] of Object.entries(s.locals)){
      const sceneRef=`scene:${id}`;check(visits.has(sceneRef),'Unvisited scene has local state.');const scene=await pkg.definition(sceneRef);
      keys(locals,Object.keys(scene.locals??{}));check(Object.values(locals).every(v=>typeof v==='boolean'),'Invalid local flag.');
    }
    if(chapter.variables||own(s.earned,'values'))values(chapter.variables,s.earned.values);
    if(chapter.inventory||own(s.earned,'items')){
      validateItems(chapter.inventory,itemDefs,s.earned.items,profile);
      check(s.earned.items.every(i=>!own(chapter.sharedItems??{},i.slot)),'A global item cannot be stored as chapter state.');
    }
    const world=a.replay?sharedWorld(pkg.game.variables,values(pkg.game.variables,a.global),await shared(a.sharedItems)):book.world;
    const attempt={chapter:ref,profile:a.profile,scene:a.scene,replay:a.replay,visits,book,world,state:createState(chapter,profile,itemDefs,world,s)};
    book.visit(attempt);if(ref===data.current)current={chapter,profile,attempt};
  }
  return current;
}
function validateItems(inv,defs,bag,profile){
  check(inv&&Array.isArray(bag),'Invalid item collection.');
  const slots=new Map(),owners=new Map(),seen=new Set(),supplied=new Map();
  for(const p of profile.items??[])supplied.set(p.slot,(supplied.get(p.slot)??0)+(p.count??1));
  for(const e of bag){
    keys(e,['slot','owner','earned','supplied','state'],['slot','owner','earned','supplied']);
    check(own(inv.slots,e.slot)&&own(inv.owners,e.owner)&&number(e.earned)&&number(e.supplied),'Unknown item, owner or quantity.');
    const def=defs.get(inv.slots[e.slot]), sum=e.earned+e.supplied, key=`${e.slot}/${e.owner}`;
    check(sum>0&&!seen.has(key)&&(def.states?def.states.includes(e.state):!own(e,'state')),'Duplicate or invalid item stack.');
    seen.add(key);slots.set(e.slot,(slots.get(e.slot)??0)+sum);owners.set(e.owner,(owners.get(e.owner)??0)+sum);
    supplied.set(e.slot,(supplied.get(e.slot)??0)-e.supplied);
    check(supplied.get(e.slot)>=0&&slots.get(e.slot)<=(def.limit??1)&&owners.get(e.owner)<=(inv.owners[e.owner].capacity??Infinity),'Item constraints exceeded.');
  }
}
