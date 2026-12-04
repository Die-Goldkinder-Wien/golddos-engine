import { requireThat } from './diagnostics.js';
import { matches } from './conditions.js';
import { inventoryRules } from './inventory.js';

/** One chapter in one play context. Profile values are never written to earned records. */
export function createState(chapter, profile, itemDefs) {
  const defaults = { ...chapter.flags }, supplied = { ...profile.flags };
  const goals=chapter.objectives??{}, provided=profile.suppliedObjectives??[];
  const inventory=inventoryRules(chapter.inventory,itemDefs);
  let earned = { flags: {}, once: [], completed: false }, sequence = 0, scene, epoch=0;
  if(chapter.inventory)earned.items=inventory.initial(profile);
  let achieved=[], locals=new Map();
  const effective = () => ({ ...defaults, ...supplied, ...earned.flags });
  function allows(condition,data,done,values,includeProfile=true) {
    return matches(condition,{
      flag:key=>Object.hasOwn(data.flags,key)?data.flags[key]:includeProfile && Object.hasOwn(supplied,key)?supplied[key]:defaults[key],
      local:key=>values&&Object.hasOwn(values,key)?values[key]:undefined,
      item:p=>inventory.has(data.items??[],p,!includeProfile),
      marked:id=>data.once.includes(id),
      objective:id=>done.includes(id)||(includeProfile&&provided.includes(id))
    });
  }
  function eligible(data,done) {
    return Object.entries(goals).every(([id,g])=>g.optional||done.includes(id)) &&
      allows(chapter.completion?.when,data,done,null,false);
  }
  function enterScene(def,restore=false) {
    scene=def;epoch++;
    const previous=locals.get(def.id)??{};
    const values=Object.fromEntries(Object.entries(def.locals??{}).map(([id,f])=>[id,
      (restore||f.restore==='retain') && Object.hasOwn(previous,id)?previous[id]:f.initial]));
    if(Object.keys(values).length)locals.set(def.id,values);
  }
  function begin() {
    const base=sequence, context=epoch, draft=structuredClone(earned), done=[...achieved], added=[];
    const values={...locals.get(scene?.id)};
    let dirty=false, progress=false, closed=false, completedNow=false;
    return {
      allows(when) { return allows(when,draft,done,values); },
      hasRun(ref) { return draft.once.includes(ref); },
      mark(ref) { if (!draft.once.includes(ref)) { draft.once.push(ref); dirty = true; } },
      remember(ref){if(!draft.once.includes(ref)){draft.once.push(ref);dirty=true;progress=true;}},
      item(op,p){
        // Validate on a private candidate: even callers catching a failed transfer see an intact draft.
        const bag=structuredClone(draft.items??[]);inventory.apply(bag,op,p);draft.items=bag;dirty=true;progress=true;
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
        requireThat(eligible(draft,done),'CHAPTER.INCOMPLETE','The chapter completion requirements are not met.');
        draft.completed = true; dirty = true; return true;
      },
      commit() {
        requireThat(!closed && base === sequence && context===epoch, 'STATE.CONFLICT', 'Transaction is no longer current.');
        closed = true;
        if(progress && chapter.completion?.mode==='automatic' && eligible(draft,done))draft.completed=true;
        completedNow=draft.completed&&!earned.completed;
        if(completedNow)requireThat(eligible(draft,done),'CHAPTER.INCOMPLETE','Completion conditions changed before commit.');
        if (dirty) {
          achieved=[...done];earned = structuredClone(draft);
          if(scene?.locals)locals.set(scene.id,{...values});
          sequence++;
        }
        return dirty;
      },
      outcomes(){return {objectives:[...added],completed:completedNow};}
    };
  }
  return {
    begin,enterScene,
    allows(when) { return allows(when,earned,achieved,locals.get(scene?.id)); },
    hasRun(ref) { return earned.once.includes(ref); },
    lastPage:ref=>earned.pages?.[ref],
    items:()=>inventory.list(earned.items??[]),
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
        ...(chapter.objectives&&{objectives:{earned:achieved,supplied:provided}}),
        ...(scene?.locals&&{locals:locals.get(scene.id)}) });
    }
  };
}
