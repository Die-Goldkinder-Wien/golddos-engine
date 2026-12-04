import {EngineError,requireThat} from './diagnostics.js';

/** One IDB read/write transaction per compare-and-swap. Tombstones retain the revision after deletion. */
export function browserSlots(provider=()=>globalThis.indexedDB){
  let connection;
  const unavailable=()=>new EngineError('SAVE.UNAVAILABLE','Local game storage is unavailable.');
  function db(){
    return connection??=new Promise((ok,fail)=>{
      let r;try{r=provider().open('golddos-checkpoints',1);}catch{fail(unavailable());return;}
      r.onupgradeneeded=()=>r.result.createObjectStore('slots');
      r.onblocked=r.onerror=()=>fail(unavailable());
      r.onsuccess=()=>{const d=r.result;d.onversionchange=()=>{connection=undefined;d.close();};ok(d);};
    }).catch(error=>{connection=undefined;throw error;});
  }
  async function access(key,write,expected,record){
    const d=await db();
    return new Promise((ok,fail)=>{
      let t;try{t=d.transaction('slots',write?'readwrite':'readonly');}catch{fail(unavailable());return;}
      const store=t.objectStore('slots'),req=store.get(key);let result,error;
      req.onsuccess=()=>{
        result=req.result??{version:0,record:null};
        if(!write)return;
        if(result.version!==expected){error=new EngineError('SAVE.CONFLICT','This slot was changed by another game session.');t.abort();return;}
        result={version:expected+1,record};
        try{store.put(result,key);}catch{error=unavailable();t.abort();}
      };
      t.oncomplete=()=>ok(result);
      t.onerror=()=>{};t.onabort=()=>fail(error??new EngineError('SAVE.WRITE','Storage operation failed; the previous checkpoint is intact.'));
    });
  }
  return {read:key=>access(key,false),compare:(key,expected,record)=>access(key,true,expected,record)};
}

/** Serialises this session's writes. Other tabs still compare the version inside the database transaction. */
export function slotSession(pkg,store){
  let chain=Promise.resolve(),autoPaused=false;
  const config=pkg.game.saves,key=id=>`${pkg.base}|${pkg.manifest.packageId}|${id}`,known=new Map();
  const check=id=>requireThat(Object.hasOwn(config.slots,id),'SAVE.SLOT','Unknown save slot.');
  const queue=fn=>{const job=chain.then(fn);chain=job.catch(()=>{});return job;};
  return {
    async list(){
      await chain;return Promise.all(Object.entries(config.slots).map(async([id,label])=>{
        const {version,record}=await store.read(key(id));return {id,label,version,occupied:record!==null};
      }));
    },
    read(id){check(id);return queue(()=>store.read(key(id)));},
    accept(id,version){known.set(id,version);if(id===config.auto)autoPaused=false;},
    write(id,expected,record){
      check(id);return queue(async()=>{const v=await store.compare(key(id),expected,record);this.accept(id,v.version);});
    },
    auto(record){
      const id=config.auto;if(!id || autoPaused)return;
      return queue(async()=>{
        if(autoPaused)return;
        try{const v=await store.compare(key(id),known.get(id)??0,record);known.set(id,v.version);}
        catch(error){autoPaused=true;throw error;}
      });
    }
  };
}
