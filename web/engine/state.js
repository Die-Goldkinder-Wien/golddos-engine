import { requireThat } from './diagnostics.js';
import { matches } from './conditions.js';
import { inventoryRules,effectiveItems,splitItems } from './inventory.js';
import {defaults as initialValues,sharedWorld,validValue} from './variables.js';

/** One chapter in one play context. Profile values are never written to earned records. */
export function createState(chapter, profile, itemDefs, world=sharedWorld(), snapshot) {
  const defaults = { ...chapter.flags }, supplied = { ...profile.flags };
  const goals=chapter.objectives??{}, provided=profile.suppliedObjectives??[];
  const inventory=inventoryRules(chapter.inventory,itemDefs);
  let earned = { flags: {}, once: [], completed: false }, sequence = 0, scene, epoch=0;
  if(chapter.inventory)earned.items=inventory.initial(profile);
  if(chapter.variables)earned.values=initialValues(chapter.variables);
  let achieved=[], locals=new Map();
  if(snapshot){
    ({earned,achieved,sequence}=structuredClone(snapshot));locals=new Map(Object.entries(structuredClone(snapshot.locals)));
  }
  const effective = () => ({ ...defaults, ...supplied, ...earned.flags });
  function allows(condition,data,done,values,includeProfile=true,globals=world.values,shared=world.items) {
    return matches(condition,{
      flag:key=>Object.hasOwn(data.flags,key)?data.flags[key]:includeProfile && Object.hasOwn(supplied,key)?supplied[key]:defaults[key],
      local:key=>values&&Object.hasOwn(values,key)?values[key]:undefined,
      item:p=>inventory.has(effectiveItems(data.items,shared,chapter.inventory?.player),p,!includeProfile),
      marked:id=>data.once.includes(id),
      value:p=>(p.scope==='global'?globals:data.values)?.[p.key],
      objective:id=>done.includes(id)||(includeProfile&&provided.includes(id))
    });
  }
  function eligible(data,done,globals,shared) {
    return Object.entries(goals).every(([id,g])=>g.optional||done.includes(id)) &&
      allows(chapter.completion?.when,data,done,null,false,globals,shared);
  }
  function enterScene(def,restore=false) {
    const oldScene=scene,oldEpoch=epoch,stored=locals.get(def.id);
    scene=def;epoch++;
    const previous=locals.get(def.id)??{};
    const values=Object.fromEntries(Object.entries(def.locals??{}).map(([id,f])=>[id,
      (restore||f.restore==='retain') && Object.hasOwn(previous,id)?previous[id]:f.initial]));
    if(Object.keys(values).length)locals.set(def.id,values);
    // A renderer can fail while attaching the prepared view; keep the prior scene transaction valid.
    return ()=>{scene=oldScene;epoch=oldEpoch;if(stored)locals.set(def.id,stored);else locals.delete(def.id);};
  }
  function begin() {
    const base=sequence, context=epoch, draft=structuredClone(earned), done=[...achieved], added=[];
    const values={...locals.get(scene?.id)};
    const stamp=world.version,globals={...world.values},updates=new Map();
    let shared=world.items,itemsChanged=false;
    const value=p=>(p.scope==='global'?globals:draft.values)?.[p.key];
    let dirty=false, progress=false, closed=false, completedNow=false;
    return {
      allows(when) { return allows(when,draft,done,values,true,globals,shared); },value,
      variable(op,p){
        const defs=p.scope==='global'?world.defs:chapter.variables??{};
        requireThat(Object.hasOwn(defs,p.key),'STATE.UNKNOWN','Unknown scoped variable.');
        const d=defs[p.key], v=op==='core:write'?p.value:op==='core:add'?value(p)+p.amount:d.initial;
        validValue(d,v);(p.scope==='global'?globals:draft.values)[p.key]=v;
        updates.set(`${p.scope}/${p.key}`,{scope:p.scope,key:p.key,value:v});dirty=true;progress=true;
      },
      hasRun(ref) { return draft.once.includes(ref); },
      mark(ref) { if (!draft.once.includes(ref)) { draft.once.push(ref); dirty = true; } },
      remember(ref){if(!draft.once.includes(ref)){draft.once.push(ref);dirty=true;progress=true;}},
      item(op,p){
        // Validate on a private candidate: even callers catching a failed transfer see an intact draft.
        const bag=effectiveItems(draft.items,shared,chapter.inventory?.player);inventory.apply(bag,op,p);
        ({local:draft.items,shared}=splitItems(bag,chapter.sharedItems??{},chapter.inventory?.player));itemsChanged=true;dirty=true;progress=true;
      },
      page(ref,id){draft.pages??={};draft.pages[ref]=id;dirty=true;},
      lastPage:ref=>draft.pages?.[ref],
      set({key, value}) {
        requireThat(Object.hasOwn(defaults,key) && typeof value === 'boolean', 'STATE.OPERATION', 'Invalid chapter flag operation.');
        if(draft.flags[key]!==value)progress=true;
        draft.flags[key] = value; dirty = true;
      },
      local({key,value}){
        requireThat(Object.hasOwn(values,key)&&typeof value==='boolean','SCENE.LOCAL','Invalid scene-local operation.');
        dirty ||= values[key]!==value;values[key]=value;
      },
      achieve(id){
        requireThat(Object.hasOwn(goals,id),'OBJECTIVE.UNKNOWN','Unknown chapter objective.');
        if(done.includes(id))return false;
        done.push(id);added.push(id);progress=true;dirty=true;return true;
      },
      complete() {
        if (draft.completed) return false;
        requireThat(eligible(draft,done,globals,shared),'CHAPTER.INCOMPLETE','The chapter completion requirements are not met.');
        draft.completed = true; dirty = true; return true;
      },
      commit() {
        requireThat(!closed && base === sequence && context===epoch && stamp===world.version, 'STATE.CONFLICT', 'Transaction is no longer current.');
        closed = true;
        if(progress && chapter.completion?.mode==='automatic' && eligible(draft,done,globals,shared))draft.completed=true;
        completedNow=draft.completed&&!earned.completed;
        if(completedNow)requireThat(eligible(draft,done,globals,shared),'CHAPTER.INCOMPLETE','Completion conditions changed before commit.');
        if (dirty) {
          achieved=[...done];earned = structuredClone(draft);
          if(scene?.locals)locals.set(scene.id,{...values});
          if([...updates.values()].some(op=>op.scope==='global')){world.values=globals;world.version++;}
          if(itemsChanged&&chapter.sharedItems){world.items=shared;world.version++;}
          sequence++;
        }
        return dirty;
      },
      outcomes(){return {objectives:[...added],completed:completedNow,updates:[...updates.values()]};}
    };
  }
  return {
    begin,enterScene,value:p=>(p.scope==='global'?world.values:earned.values)?.[p.key],
    snapshot:()=>structuredClone({earned,achieved,sequence,locals:Object.fromEntries(locals)}),
    allows(when) { return allows(when,earned,achieved,locals.get(scene?.id)); },
    hasRun(ref) { return earned.once.includes(ref); },
    lastPage:ref=>earned.pages?.[ref],
    items:()=>inventory.list(effectiveItems(earned.items,world.items,chapter.inventory?.player)),
    objectives(){return Object.entries(goals).map(([id,g])=>({id,label:g.label,optional:!!g.optional,
      earned:achieved.includes(id),supplied:provided.includes(id)}));},
    get completed(){return earned.completed;},
    get sequence(){return sequence;},
    applyEvent(ref, event) {
      if (event.once && earned.once.includes(ref)) return false;
      const tx = begin();
      for (const { type, params } of event.effects) {
        requireThat(type === 'core:set-flag','STATE.OPERATION','Unsupported state operation.');
        tx.set(params);
      }
      if (event.once) tx.mark(ref);
      tx.commit();
      return true;
    },
    complete() {
      const tx=begin();return tx.complete() && tx.commit();
    },
    inspect() {
      return structuredClone({ sequence, effectiveFlags: effective(), supplied, earned,
        ...(chapter.objectives&&{objectives:{earned:achieved,supplied:provided}}),...(Object.keys(world.defs).length&&{global:world.values}),
        ...(scene?.locals&&{locals:locals.get(scene.id)}) });
    }
  };
}
