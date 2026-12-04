import {requireThat} from './diagnostics.js';

const tokens=s=>[...s.matchAll(/\{([a-z][a-z0-9-]*)\}/g)].map(m=>m[1]);
export function textParams(msg){
  return new Set(typeof msg==='string'?tokens(msg):[msg.count,...Object.entries(msg).filter(([k])=>k!=='count').flatMap(([,s])=>tokens(s))]);
}
export function checkParams(msg,args,where){
  const wanted=textParams(msg);
  requireThat(wanted.size===Object.keys(args).length&&Object.keys(args).every(k=>wanted.has(k)),
    'LOCALE.PARAMS','Translation parameters do not match the message.',where);
}
export function formatText(msg,values,tag,where,formats={}){
  checkParams(msg,values,where);
  if(typeof msg!=='string'){
    const n=values[msg.count];requireThat(Number.isFinite(n),'LOCALE.PARAMS','A plural selector requires a number.',where);
    msg=msg[new Intl.PluralRules(tag).select(n)]??msg.other;
  }
  return msg.replace(/\{([a-z][a-z0-9-]*)\}/g,(_,k)=>{
    const format=formats[k]?.format;
    if(format){
      requireThat(Number.isFinite(values[k])&&Math.abs(values[k])<=8.64e15,'LOCALE.PARAMS','Expected a date/time epoch value.',where);
      return new Intl.DateTimeFormat(tag,{...(format!=='time'&&{dateStyle:'medium'}),...(format!=='date'&&{timeStyle:'short'}),timeZone:'UTC'}).format(values[k]);
    }
    return typeof values[k]==='number'?new Intl.NumberFormat(tag).format(values[k]):String(values[k]);
  });
}
