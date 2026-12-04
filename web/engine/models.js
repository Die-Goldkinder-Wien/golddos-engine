// One WebGL surface per active model-bearing scene. Composite its transparent
// output into the existing 2D draw order; gameplay never talks to Three.js.
export async function sceneModels(media, invalidate) {
  const entries=[...media.values()].filter(m=>m.category==='model');
  if(!entries.length)return null;
  const canvas=document.createElement('canvas'), models=new Map(), failed=new Set(), cache=new WeakMap();
  let three, renderer, world, camera, current, dead=false, reason=null;
  function report(code) {
    if(dead||reason===code)return;
    reason=code;queueMicrotask(()=>{if(!dead)invalidate();});
  }
  const lost=e=>{e.preventDefault();report('lost');};
  canvas.addEventListener('webglcontextlost',lost);
  try {
    const gl=canvas.getContext('webgl2',{alpha:true,antialias:true});
    if(!gl)report('unsupported');
    else {
      three=await import('../vendor/three-0.183.2/build/three.module.min.js');
      const {GLTFLoader}=await import('../vendor/three-0.183.2/examples/jsm/loaders/GLTFLoader.js');
      renderer=new three.WebGLRenderer({canvas,context:gl,alpha:true,antialias:true});
      renderer.setClearColor(0,0);
      world=new three.Scene();camera=new three.OrthographicCamera(-1,1,1,-1,.01,20);
      camera.position.z=4;
      const light=new three.DirectionalLight(0xffffff,2);
      light.position.set(2,3,4);world.add(light,new three.HemisphereLight(0xffffff,0x9095b0,1.8));
      const manager=new three.LoadingManager();
      manager.setURLModifier(url=>{if(url.startsWith('blob:'))return url;throw Error('Only embedded GLB resources are supported.');});
      const loader=new GLTFLoader(manager);
      for(const entry of entries) {
         try {
          if(entry.placeholder){
            // Studio can inspect and rotate a visibly provisional mesh before a GLB exists.
            models.set(entry.id,new three.Mesh(new three.IcosahedronGeometry(.8,0),
              new three.MeshStandardMaterial({color:0xd37add,flatShading:true})));
            continue;
          }
           if(!entry.blob)throw Error('Unavailable model.');
          const {scene}=await loader.parseAsync(await entry.blob.arrayBuffer(),'');
          const sphere=new three.Box3().setFromObject(scene).getBoundingSphere(new three.Sphere());
          if(!(sphere.radius>0 && Number.isFinite(sphere.radius)))throw Error('Empty model bounds.');
          const pivot=new three.Group(), centered=new three.Group();
          centered.add(scene);centered.position.copy(sphere.center).multiplyScalar(-1);
          pivot.add(centered);pivot.scale.setScalar(.91/sphere.radius);
          models.set(entry.id,pivot);
        } catch {failed.add(entry.id);}
      }
      if(failed.size)report('asset');
    }
  } catch {report('failed');}
  function status(){return reason??'full';}
  function image(spec,width,height,pose={}) {
    if(dead||!renderer||['lost','failed','unsupported'].includes(reason)||!models.has(spec.asset))return null;
    try {
      const yaw=(spec.yaw??0)+(pose.yaw??0),pitch=Math.max(-85,Math.min(85,(spec.pitch??0)+(pose.pitch??0))),zoom=pose.zoom??1;
      const scale=Math.min(1,512/Math.max(1,width,height));
      const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
      const key=`${w}:${h}:${yaw}:${pitch}:${zoom}`;
      const previous=cache.get(spec);if(previous?.key===key)return previous.image;
      if(glLost()){report('lost');return null;}
      const model=models.get(spec.asset);
      if(current!==model){if(current)world.remove(current);world.add(model);current=model;}
      model.rotation.set(pitch*Math.PI/180,yaw*Math.PI/180,0,'YXZ');
      camera.right=Math.max(1,w/h)/zoom;camera.left=-camera.right;
      camera.top=Math.max(1,h/w)/zoom;camera.bottom=-camera.top;camera.updateProjectionMatrix();
      renderer.setSize(w,h,false);renderer.render(world,camera);
      const copy=previous?.image??document.createElement('canvas');
      copy.width=w;copy.height=h;copy.getContext('2d').drawImage(canvas,0,0);
      cache.set(spec,{key,image:copy});return copy;
    } catch {report('failed');return null;}
  }
  function glLost(){return renderer.getContext().isContextLost();}
  function dispose() {
    dead=true;canvas.removeEventListener('webglcontextlost',lost);
    const textures=new Set(),materials=new Set(),geometry=new Set();
    for(const root of models.values())root.traverse(o=>{
      if(o.geometry)geometry.add(o.geometry);
      if(o.material)for(const m of [].concat(o.material))materials.add(m);
    });
    for(const m of materials){for(const v of Object.values(m))if(v?.isTexture)textures.add(v);m.dispose();}
    for(const t of textures){t.dispose();t.source?.data?.close?.();}
    for(const g of geometry)g.dispose();
    models.clear();renderer?.dispose();renderer?.forceContextLoss();
  }
  return {image,status,dispose};
}
