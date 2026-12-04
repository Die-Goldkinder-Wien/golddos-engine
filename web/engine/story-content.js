import { requireThat } from './diagnostics.js';

// One walk for schema/capability validation, reference discovery and contextual checks.
function* topCalls(doc) {
  function* steps(list, path) {
    for (const [i, step] of (list ?? []).entries()) {
      if (step.when) yield [step.when, 'condition', `${path}/${i}/when`];
      yield [step, ['core:set-flag','core:set-local'].includes(step.type) ? 'effect' : 'action', `${path}/${i}`];
    }
  }
  if (doc.kind === 'chapter') {
    if(doc.completion?.when) yield [doc.completion.when,'condition','/completion/when'];
  } else if (doc.kind === 'scene') {
    for (const [i, obj] of doc.objects.entries()) {
      if (obj.when) yield [obj.when, 'condition', `/objects/${i}/when`];
      if (obj.visibleWhen) yield [obj.visibleWhen, 'condition', `/objects/${i}/visibleWhen`];
      yield [obj.action, 'action', `/objects/${i}/action`];
    }
  } else if (doc.kind === 'event') {
    if (doc.effects) for (const [i, e] of doc.effects.entries()) yield [e, 'effect', `/effects/${i}`];
    else yield* steps(doc.steps, '/steps');
  } else if (doc.kind === 'dialogue') {
    for (const [id, node] of Object.entries(doc.nodes)) {
      for (const [i, choice] of (node.choices ?? []).entries()) {
        const path = `/nodes/${id}/choices/${i}`;
        if (choice.when) yield [choice.when, 'condition', `${path}/when`];
        yield* steps(choice.steps, `${path}/steps`);
      }
    }
    yield* steps(doc.onComplete, '/onComplete');
  } else if (doc.kind === 'view') {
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

export function* calls(doc) {
  for(const entry of topCalls(doc)){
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
}
