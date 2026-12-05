import test from 'node:test';
import assert from 'node:assert/strict';
import {frameAt,sceneMotion} from '../web/engine/motion.js';
import {checkGlb} from '../web/engine/glb.js';
import {root,io,code,pin,fixture,edit} from './helpers.js';
import {validatePackage} from '../web/engine/content.js';

function clock(){
  const frames=new Map();let id=0;
  return {request(fn){frames.set(++id,fn);return id;},unschedule(key){frames.delete(key);},
    get pending(){return frames.size;},tick(time){const work=[...frames.values()];frames.clear();for(const f of work)f(time);}};
}
test('sprite player: precise frame boundaries, terminal paint, pause, independent ambient/speech, cancellation and reduced motion',async()=>{
  const frames=[{ms:30,asset:'a'},{ms:50,asset:'b'}];
  assert.equal(frameAt(frames,30,true).asset,'b');assert.equal(frameAt(frames,80,true).asset,'a');
  const obj={id:'actor',sprite:{initial:'idle',speaker:'speaker:a',speaking:'speaking',states:{idle:'idle',speaking:'speak',wave:'wave'}}};
  const library=new Map([['idle',{frames:[{ms:10,asset:'idle'}]}],['wave',{frames}],['speak',{frames:[{ms:100,asset:'mouth'}]}]]);
  const c=clock(),painted=[];let reduce=false;
  const motion=sceneMotion({scene:{objects:[obj]},location:{},library},()=>painted.push(motion.frame(obj).asset),
    {request:c.request,unschedule:c.unschedule,reduced:()=>reduce});
  motion.show();assert.equal(c.pending,0,'static scene has no idle RAF');
  const ac=new AbortController(),run=motion.animate({target:'actor',state:'wave',mode:'hold'},ac.signal);
  c.tick(100);c.tick(131);assert.equal(painted.at(-1),'b');
  motion.pause(true);assert.equal(c.pending,0);c.tick(5000);motion.pause(false);
  c.tick(5010);c.tick(5061);assert.equal(c.pending,1,'hold terminal frame through a paint');
  c.tick(5077);await run;assert.equal(painted.at(-1),'b');assert.equal(c.pending,0);
  motion.speaking('speaker:a');assert.equal(painted.at(-1),'mouth');motion.speaking(null);assert.equal(painted.at(-1),'b');
  const pending=motion.animate({target:'actor',state:'wave'},ac.signal);ac.abort();await assert.rejects(pending);
  c.tick(5093);assert.equal(c.pending,0);
  reduce=true;
  const short=motion.animate({target:'actor',state:'wave'},new AbortController().signal);
  c.tick(5100);c.tick(5116);await short;assert.ok(painted.includes('b'));motion.dispose();
});
test('sustained slow frames simplify ambient animation without preventing authored completion',async()=>{
  const c=clock(),obj={id:'a',sprite:{initial:'idle',states:{idle:'clip'}}};let notices=0;
  const m=sceneMotion({scene:{objects:[obj]},location:{},library:new Map([['clip',{frames:[{ms:50,asset:'a'},{ms:50,asset:'b'}]}]])},
    ()=>{},{request:c.request,unschedule:c.unschedule,reduced:()=>false,onSimplified(){notices++;}});
  m.show();for(let i=0;i<45;i++)c.tick(i*60);
  assert.equal(notices,1);assert.equal(c.pending,0);
  const job=m.animate({target:'a',state:'idle'},new AbortController().signal);
  for(let i=0;i<6;i++)c.tick(3000+i*50);await job;m.dispose();
});
test('invalid media identify the failing asset; registered byte budgets are enforced',async()=>{
  assert.throws(()=>checkGlb(new ArrayBuffer(16),{}),code('MODEL.INVALID'));
  const files=fixture('1.9.0'),opts={...io(files),contracts:await pin('1.9.0')};
  edit(files,'manifest.json',m=>{m.budgets={assetBytes:1};});
  assert.equal((await validatePackage(root,opts)).diagnostics[0].code,'BUDGET.ASSET');
  edit(files,'manifest.json',m=>{delete m.budgets;});
  files.set('assets/switch.svg',Buffer.from('not an image'));
  const [d]=(await validatePackage(root,opts)).diagnostics;
  assert.deepEqual([d.code,d.file,d.ref],['ASSET.FORMAT','assets/switch.svg','asset:switch']);
});
