// The same evaluator is used by choices, hotspots, scene visibility and chapter completion.
export function matches(condition, read) {
  if (!condition) return true;
  const {type,params:p}=condition;
  switch(type) {
    case 'core:flag': return read.flag(p.key)===p.value;
    case 'core:local': return read.local(p.key)===p.value;
    case 'core:objective': return read.objective(p.objective)===p.value;
    case 'core:all': return p.conditions.every(c=>matches(c,read));
    case 'core:any': return p.conditions.some(c=>matches(c,read));
    case 'core:not': return !matches(p.condition,read);
    default: return false;
  }
}
