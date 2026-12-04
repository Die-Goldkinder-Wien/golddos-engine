import { requireThat } from './diagnostics.js';

/** One scene-owned invocation. Event transactions span nested steps and user/presentation waits. */
export async function playAction(first, { state, library, text, language,record, changed, signal, ask, focus, feedback, stageScene, chapter, scene, wait, delay, present, openView, control,atomic=false }) {
  let destination;
  const reactions=[];
  const check = () => signal.throwIfAborted();
  async function checkpoint(scope=signal) {
    for (let held; (held = wait(scope));) await held;
    scope.throwIfAborted();
  }
  function commit(tx, ref, announce=true) {
    check();
    if (tx.commit()) {
      if(announce)record('state.committed',ref);
      const {objectives,completed,updates}=tx.outcomes();
      for(const u of updates)record('variable.changed',`${u.scope}/${u.key}`,u);
      for(const id of objectives){
        record('objective.completed',`${chapter}/${id}`);
        if(scene.onObjective?.[id])reactions.push(scene.onObjective[id]);
      }
      if(completed)record('chapter.completed',chapter);
      changed();
    }
  }
  async function steps(list, frame) {
    for (const step of list ?? []) {
      await checkpoint();
      if ((frame?.tx ?? state).allows(step.when)) await action(step, frame);
      if (destination) break;
    }
  }
  async function event(ref, parent) {
    const doc = library.get(ref), frame = parent ?? { tx:state.begin(), done:[] };
    const key=doc.scope==='scene'?`scene:${scene.id}/${ref}`:ref;
    if (doc.once && frame.tx.hasRun(key)) return 'skipped';
    record('event.started', ref);
    try {
      await steps(doc.effects ?? doc.steps, frame); await checkpoint();
      if (doc.once) frame.tx.mark(key);
      frame.done.push(['event.completed', ref]);
      if (!parent) {
        commit(frame.tx, ref);
        for (const [type,id] of frame.done) record(type,id);
      }
    } catch (error) { record(signal.aborted ? 'event.cancelled' : 'event.failed',ref); throw error; }
  }
  async function dialogue(ref, frame) {
    const doc = library.get(ref);
    let current = doc.entries?.find(e=>(frame?.tx??state).allows(e.when))?.to??doc.entry;
    record('dialogue.started',ref);
    try {
      while (current && !destination) {
        await checkpoint();
        const node = doc.nodes[current];
        await steps(node.before,frame);
        if(destination)break;
        const options = node.choices?.filter(c => (frame?.tx ?? state).allows(c.when)) ?? [];
        const choiceId = await ask({ ref, node:current, speakerRef:node.speaker, speaker:text(library.get(node.speaker).name), text:text(node.text),
          choices:options.map(c=>({id:c.id,label:text(c.label)})) });
        await checkpoint();
        const choice = options.find(c=>c.id === choiceId);
        requireThat(node.choices ? !!choice : choiceId === null, 'DIALOGUE.CHOICE', 'Unavailable dialogue response.');
        if (choice) { record('dialogue.choice',`${ref}/${current}/${choice.id}`); await steps(choice.steps, frame); }
        if(atomic)frame.tx.remember(`${ref}/${current}`);
        if(!destination)await steps(node.after,frame);
        current = choice ? choice.next : node.next;
      }
      if (destination) { record('dialogue.cancelled',ref); return; }
      await steps(doc.onComplete, frame); await checkpoint();
      if(atomic)frame.tx.remember(ref);
      record('dialogue.completed',ref);
    } catch (error) { record(signal.aborted ? 'dialogue.cancelled' : 'dialogue.failed', ref); throw error; }
  }
  async function interactiveView(ref,frame) {
    const doc=library.get(ref);
    const read=frame?.tx??state;
    let id=doc.entries?.find(e=>read.allows(e.when))?.to??
      ((doc.restore==='last'&&read.lastPage(ref))||doc.entry);
    record('view.opened',ref);
    try {
      while(id && !destination){
        await checkpoint();
        const page=doc.pages[id], choices=(page.controls??[]).filter(c=>(frame?.tx??state).allows(c.when));
        const response=await openView({ref,page:id,title:text(doc.title),text:text(page.text),image:page.image,model:page.model,
          ...(page.input&&{input:{label:text(page.input.label),submit:text(page.input.submit)}}),
          choices:choices.map(c=>({id:c.id,label:text(c.label),...(c.area&&{area:c.area})}))});
        await checkpoint();
        if(page.input && response && typeof response==='object'){
          const norm=s=>s.normalize('NFC').trim().toLocaleLowerCase(language());
          const next=page.input.answers.find(a=>norm(text(a.value))===norm(response.input))?.next??page.input.otherwise;
          if(doc.restore==='last')frame.tx.page(ref,id);
          record('view.input',`${ref}/${id}`);id=next;continue;
        }
        const choice=choices.find(c=>c.id===response);
        requireThat(choices.length?!!choice:response===null,'VIEW.CHOICE','Unavailable view control.');
        if(choice){record('view.choice',`${ref}/${id}/${choice.id}`);await steps(choice.steps,frame);}
        if(doc.restore==='last')frame.tx.page(ref,id);
        id=choice?.next;
      }
      record(destination?'view.exited':'view.completed',ref);
    } catch(error){record(signal.aborted?'view.cancelled':'view.failed',ref);throw error;}
  }
  async function cue(type,params,scope) {
    scope.throwIfAborted();
    if(atomic&&type==='core:animate')record('animation.started',params.target);
    if(type==='core:focus')await focus(params,scope);
    else await control.decorative(s=>present(type.slice(5),params,s),scope);
    scope.throwIfAborted();await checkpoint(scope);
    record(type==='core:focus'?'camera.focused':`${type.slice(5)}.completed`,params.target??params.asset);
  }
  async function together(actions) {
    const group=new AbortController(), abort=()=>group.abort(signal.reason);
    signal.addEventListener('abort',abort,{once:true});
    const running=actions.map(c=>cue(c.type,c.params,group.signal));
    try { await Promise.all(running); }
    catch(error){group.abort(error);await Promise.allSettled(running);throw error;}
    finally{signal.removeEventListener('abort',abort);}
  }
  async function action({type,params:p}, frame) {
    check();
    switch (type) {
      case 'core:run-event': return event(p.event,frame);
      case 'core:dialogue': return dialogue(p.dialogue,frame);
      case 'core:open-view': return interactiveView(p.view,frame);
      case 'core:together': return together(p.actions);
      case 'core:animate': case 'core:effect': case 'core:sound': case 'core:focus': return cue(type,p,signal);
      case 'core:feedback': feedback(text(p.text,undefined,Object.fromEntries(Object.entries(p.args??{}).map(([k,v])=>[k,(frame?.tx??state).value(v)])),p.args)); break;
      case 'core:write':case 'core:add':case 'core:reset-value':frame.tx.variable(type,p);break;
      case 'core:delay': await control.decorative(s=>delay(p.ms,s));await checkpoint();break;
      case 'core:give':case 'core:take':case 'core:transfer':case 'core:item-state':
        frame.tx.item(type,p);frame.done.push(['inventory.changed',p.slot]);break;
      case 'core:solve':{
        const doc=library.get(p.puzzle);
        if(frame.tx.hasRun(p.puzzle))return 'skipped';
        if(!frame.tx.allows(doc.when)){feedback(text(doc.incomplete));return 'incomplete';}
        frame.tx.remember(p.puzzle);await steps(doc.success,frame);frame.done.push(['puzzle.completed',p.puzzle]);break;
      }
      case 'core:transition': destination = await stageScene(p.scene,p.entry); check(); break;
      case 'core:achieve': {
        const tx=frame?.tx??state.begin();if(!tx.achieve(p.objective))return 'skipped';
        if(!frame)commit(tx,`${chapter}/${p.objective}`);break;
      }
      case 'core:set-local': case 'core:set-flag': {
        const tx = frame?.tx ?? state.begin(); if(type==='core:set-local')tx.local(p);else tx.set(p);
        if (!frame) commit(tx,p.key); break;
      }
      case 'core:complete-chapter': {
        const tx=frame?.tx??state.begin();if(!tx.complete())return 'skipped';
        if(!frame)commit(tx,chapter,false);
        break;
      }
      default: requireThat(false,'CAPABILITY.UNSUPPORTED',`Unsupported action ${type}.`);
    }
  }
  try {
    const frame=atomic?{tx:state.begin(),done:[]}:undefined;
    const outcome = await action(first,frame) ?? 'completed';
    if(frame){await checkpoint();commit(frame.tx,first.params.event??first.type);for(const [type,ref] of frame.done)record(type,ref);}
    while(!destination && reactions.length){await checkpoint();await event(reactions.shift());}
    await checkpoint();return { destination, outcome };
  }
  catch (error) { destination?.view?.dispose(); throw error; }
}
