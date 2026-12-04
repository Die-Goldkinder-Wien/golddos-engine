import {requireThat} from './diagnostics.js';

export function validValue(def,value,where){
  requireThat(def && typeof value===typeof def.initial && (typeof value!=='number' ||
    (Number.isSafeInteger(value)&&value>=(def.min??-Infinity)&&value<=(def.max??Infinity))) &&
    (!def.choices||def.choices.includes(value)),'STATE.VALUE','Value is outside its declared type or range.',where);
}
export function defaults(defs={}){
  return Object.fromEntries(Object.entries(defs).map(([k,d])=>[k,d.initial]));
}
export function checkVariables(defs,at){
  for(const [k,d] of Object.entries(defs??{})){
    const p=at(k);
    requireThat((typeof d.initial==='number'||d.min===undefined&&d.max===undefined)&&
      (typeof d.initial==='string'||!d.choices),'STATE.TYPE','Incompatible variable constraints.',p);
    validValue(d,d.initial,p);
  }
}
export function sharedWorld(defs={},values=defaults(defs),items=[]){
  return {defs,values:{...values},items:structuredClone(items),version:0};
}
