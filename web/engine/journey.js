import {sharedWorld} from './variables.js';

/** Per Engine entry session. Records never own views, scheduled work or browser storage. */
export function chapterJourney(world=sharedWorld(),records={}) {
  const checkpoints=new Map(), completions=new Map(Object.entries(structuredClone(records)));
  return {
    world,records:()=>structuredClone(Object.fromEntries(completions)),
    attempts:()=>[...checkpoints.values()],
    status(ref){return completions.has(ref)?'completed':checkpoints.has(ref)?'active':'not-started';},
    checkpoint(ref){return checkpoints.get(ref);},
    visit(attempt) {if(!attempt.state.completed)checkpoints.set(attempt.chapter,attempt);},
    finish(attempt,chapter){
      if(!attempt.state.completed)return false;
      if(checkpoints.get(attempt.chapter)===attempt)checkpoints.delete(attempt.chapter);
      if(attempt.replay || completions.has(attempt.chapter))return false;
      completions.set(attempt.chapter,{
        objectives:attempt.state.objectives().filter(g=>g.earned).map(g=>g.id),
        rewards:Object.keys(chapter.completion?.rewards??{})
      });
      return true;
    },
    rewards(ref){return [...(completions.get(ref)?.rewards??[])];},
    inspect(refs){return Object.fromEntries(refs.map(ref=>[ref,{status:this.status(ref),rewards:this.rewards(ref),
      ...(completions.has(ref)&&{objectives:[...completions.get(ref).objectives]})}]));}
  };
}
