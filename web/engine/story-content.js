import { requireThat } from './diagnostics.js';
import {applies} from './gui-content.js';

// One walk for schema/capability validation, reference discovery and contextual checks.
function* topCalls(doc,context) {
  function* steps(list, path) {
    for (const [i, step] of (list ?? []).entries()) {
      if (step.when) yield [step.when, 'condition', `${path}/${i}/when`];
      yield [step, ['core:set-flag','core:set-local','core:give','core:take','core:transfer','core:item-state','core:write','core:add','core:reset-value'].includes(step.type) ? 'effect' : 'action', `${path}/${i}`];
    }
  }
  if(doc.kind==='game'){
    for(const [id,b] of Object.entries(doc.hud?.buttons??{})){
      if(context&&!applies(b,context.chapter,context.scene))continue;
      for(const field of ['visibleWhen','enabledWhen','action'])if(b[field])yield [b[field],field==='action'?'action':'condition',`/hud/buttons/${id}/${field}`];
    }
    for(const [id,c] of Object.entries(doc.hud?.components??{}))if(c.visibleWhen)yield [c.visibleWhen,'condition',`/hud/components/${id}/visibleWhen`];
  }else if (doc.kind === 'chapter') {
    if(doc.completion?.when) yield [doc.completion.when,'condition','/completion/when'];
    for(const [i,r] of (doc.inventory?.recipes??[]).entries()){
      if(r.when)yield [r.when,'condition',`/inventory/recipes/${i}/when`];
      yield [r.action,'action',`/inventory/recipes/${i}/action`];
    }
  } else if (doc.kind === 'scene'||doc.kind==='entity') {
    const objects=doc.kind==='entity'?[doc.template]:doc.objects;
    for (const [i, obj] of objects.entries()) {
      const path=doc.kind==='entity'?'/template':`/objects/${i}`;
      if (obj.when) yield [obj.when, 'condition', `${path}/when`];
      if (obj.visibleWhen) yield [obj.visibleWhen, 'condition', `${path}/visibleWhen`];
      if(obj.action)yield [obj.action, 'action', `${path}/action`];
      for(const [id,v] of Object.entries(obj.verbs??{})){
        if(v.when)yield [v.when,'condition',`${path}/verbs/${id}/when`];
        yield [v.action,'action',`${path}/verbs/${id}/action`];
      }
    }
  } else if(doc.kind==='item'){
    if(doc.action)yield [doc.action,'action','/action'];
  } else if(doc.kind==='puzzle'){
    yield [doc.when,'condition','/when'];yield* steps(doc.success,'/success');
    for(const [i,h] of (doc.hints??[]).entries())if(h.when)yield [h.when,'condition',`/hints/${i}/when`];
  } else if (doc.kind === 'event') {
    if (doc.effects) for (const [i, e] of doc.effects.entries()) yield [e, 'effect', `/effects/${i}`];
    else yield* steps(doc.steps, '/steps');
  } else if (doc.kind === 'dialogue') {
    for(const [i,e] of (doc.entries??[]).entries())yield [e.when,'condition',`/entries/${i}/when`];
    for (const [id, node] of Object.entries(doc.nodes)) {
      yield* steps(node.before,`/nodes/${id}/before`);yield* steps(node.after,`/nodes/${id}/after`);
      for (const [i, choice] of (node.choices ?? []).entries()) {
        const path = `/nodes/${id}/choices/${i}`;
        if (choice.when) yield [choice.when, 'condition', `${path}/when`];
        yield* steps(choice.steps, `${path}/steps`);
      }
    }
    yield* steps(doc.onComplete, '/onComplete');
  } else if (doc.kind === 'view') {
    for(const [i,e] of (doc.entries??[]).entries())yield [e.when,'condition',`/entries/${i}/when`];
    for (const [id,page] of Object.entries(doc.pages)) {
      for (const [i,c] of (page.controls ?? []).entries()) {
        const path=`/pages/${id}/controls/${i}`;
        if (c.when) yield [c.when,'condition',`${path}/when`];
        yield* steps(c.steps,`${path}/steps`);
      }
    }
  }
}

function* children(call,path,depth=0) {
  requireThat(depth<16,'CONDITION.DEPTH','Condition nesting exceeds 16 levels.',{pointer:path});
  const {type,params}=call;
  const nested=type==='core:not'?[[params.condition,`${path}/params/condition`]]:
    ['core:all','core:any'].includes(type)?params.conditions.map((c,i)=>[c,`${path}/params/conditions/${i}`]):[];
  for(const [child,p] of nested){yield [child,'condition',p];yield* children(child,p,depth+1);}
}

export function* calls(doc,context) {
  for(const entry of topCalls(doc,context)){
    yield entry;
    const [call,role,path]=entry;
    if(role==='condition')yield* children(call,path);
    if(call.type==='core:together'){
      for(const [i,cue] of call.params.actions.entries())yield [cue,'action',`${path}/params/actions/${i}`];
    }
  }
}

export function checkDialogue(doc, at, link, text) {
  const exits = new Set(), parents = new Map();
  function nodeRef(id, path) {
    requireThat(Object.hasOwn(doc.nodes, id), 'REF.MISSING', `Unknown dialogue node ${id}.`, at(path));
  }
  nodeRef(doc.entry, '/entry');
  for(const [i,e] of (doc.entries??[]).entries())nodeRef(e.to,`/entries/${i}/to`);
  for (const [id, node] of Object.entries(doc.nodes)) {
    const path = `/nodes/${id}`, choices = new Set();
    link(node.speaker, 'speaker', `${path}/speaker`); text(node.text, at(`${path}/text`));
    const edge = (next, pointer) => {
      if (!next) { exits.add(id); return; }
      nodeRef(next, pointer);
      if (!parents.has(next)) parents.set(next, []);
      parents.get(next).push(id);
    };
    if (!node.choices) edge(node.next, `${path}/next`);
    else {
      requireThat(node.choices.some(c => !c.when), 'DIALOGUE.FALLBACK', 'Provide at least one unconditional choice.', at(`${path}/choices`));
      node.choices.forEach((c, i) => {
        const p = `${path}/choices/${i}`;
        requireThat(!choices.has(c.id), 'ID.DUPLICATE', `Duplicate choice ${c.id}.`, at(`${p}/id`));
        choices.add(c.id); text(c.label, at(`${p}/label`)); edge(c.next, `${p}/next`);
      });
    }
  }
  // Loops are allowed, but every node needs a path to a normal ending.
  for (const id of exits) for (const parent of parents.get(id) ?? []) exits.add(parent);
  for (const id of Object.keys(doc.nodes)) requireThat(exits.has(id), 'DIALOGUE.NO_EXIT', 'No path to dialogue completion.', at(`/nodes/${id}`));
  const reachable=new Set([doc.entry,...(doc.entries??[]).map(e=>e.to)]);
  for(const id of reachable){
    const n=doc.nodes[id];if(n.next)reachable.add(n.next);
    for(const c of n.choices??[])if(c.next)reachable.add(c.next);
  }
  for(const [id,n] of Object.entries(doc.nodes))if(n.mandatory)requireThat(reachable.has(id),'DIALOGUE.UNREACHABLE','Mandatory dialogue node is unreachable.',at(`/nodes/${id}`));
}
