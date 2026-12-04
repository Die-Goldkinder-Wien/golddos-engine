import {requireThat} from './diagnostics.js';

const sum=entry=>entry.earned+entry.supplied;
const own=(o,k)=>Object.hasOwn(o,k);

/** Slots are stable instance IDs. Counts from profiles remain distinguishable, even after transfers. */
export function inventoryRules(config,defs=new Map()){
  const {slots={},owners={},player}=config??{};
  function check(p,where={}){
    const at=key=>({...where,pointer:`${where.pointer??''}/${key}`});
    requireThat(own(slots,p.slot),'ITEM.SLOT',`Unknown item slot ${p.slot}.`,at('slot'));
    for(const key of ['owner','to'])if(p[key])requireThat(own(owners,p[key]),'ITEM.OWNER',`Unknown item owner ${p[key]}.`,at(key));
    const def=defs.get(slots[p.slot]);
    requireThat(def,'ITEM.DEFINITION','Missing item definition.',at('slot'));
    if(p.state)requireThat(def.states?.includes(p.state),'ITEM.STATE','Unknown item state.',at('state'));
    if(p.count!==undefined)requireThat(Number.isSafeInteger(p.count)&&p.count>0 && p.count<100000,'ITEM.COUNT','Invalid item quantity.',at('count'));
    return def;
  }
  function find(bag,slot,owner=player){return bag.find(i=>i.slot===slot&&i.owner===owner);}
  function has(bag,p,actual=false){
    const e=find(bag,p.slot,p.owner);
    return !!e && (actual?e.earned:sum(e)) >= (p.count??1) && (!p.state || e.state===p.state);
  }
  function apply(bag,op,p,fromProfile=false){
    const def=check(p),owner=p.owner??player,count=p.count??1;
    const entry=find(bag,p.slot,owner);
    function deposit(to,earned,supplied,state){
      const current=find(bag,p.slot,to), n=earned+supplied;
      const total=bag.filter(e=>e.slot===p.slot).reduce((a,e)=>a+sum(e),0);
      requireThat(total+n<=(def.limit??1),'ITEM.LIMIT','Item quantity limit reached.');
      const capacity=owners[to].capacity;
      requireThat(!capacity || bag.filter(e=>e.owner===to).reduce((a,e)=>a+sum(e),0)+n<=capacity,'ITEM.CAPACITY','Inventory owner is full.');
      if(current){
        requireThat(current.state===state,'ITEM.STATE','Stacks in different states cannot be merged.');
        current.earned+=earned;current.supplied+=supplied;
      }else bag.push({slot:p.slot,owner:to,earned,supplied,...(state&&{state})});
    }
    if(op==='core:give'){deposit(owner,fromProfile?0:count,fromProfile?count:0,def.states?.[0]);return;}
    requireThat(entry && sum(entry)>=count,'ITEM.MISSING','The owner does not have the requested quantity.');
    if(op==='core:item-state'){entry.state=p.state;return;}
    requireThat(op==='core:take'||op==='core:transfer','ITEM.OPERATION','Unsupported inventory operation.');
    const transfer=op==='core:transfer';
    requireThat(transfer?def.transferable!==false:def.removable!==false,'ITEM.RESTRICTED','The item does not allow this operation.');
    if(transfer)requireThat(owner!==p.to,'ITEM.OWNER','A transfer requires two different owners.');
    const supplied=Math.min(count,entry.supplied),earned=count-supplied;
    entry.earned-=earned;entry.supplied-=supplied;
    if(!sum(entry))bag.splice(bag.indexOf(entry),1);
    if(transfer)deposit(p.to,earned,supplied,entry.state);
  }
  return {check,has,apply,initial(profile){
    const bag=[];for(const p of profile.items??[])apply(bag,'core:give',p,true);return bag;
  },list(bag){return bag.filter(e=>e.owner===player).map(e=>{
    const item=defs.get(slots[e.slot]);return {...e,count:sum(e),name:item.name,description:item.description,
      category:item.category,attributes:structuredClone(item.attributes??{}),action:!!item.action};
  });}};
}

// Shared earned units travel between chapters. Profile units stay in their attempt, including after transfers.
export function effectiveItems(local,shared,player){
  const rows=structuredClone(local??[]);
  for(const entry of shared){
    const e=rows.find(i=>i.slot===entry.slot&&i.owner===player);
    if(e){e.earned+=entry.earned;if(entry.state)e.state=entry.state;}
    else rows.push({...entry,owner:player,supplied:0});
  }
  return rows;
}
export function splitItems(rows,slots,player){
  const local=[],shared=[];
  for(const e of rows){
    if(!own(slots,e.slot)||e.owner!==player){local.push(e);continue;}
    if(e.earned)shared.push({slot:e.slot,earned:e.earned,...(e.state&&{state:e.state})});
    if(e.supplied)local.push({...e,earned:0});
  }
  return {local,shared};
}
