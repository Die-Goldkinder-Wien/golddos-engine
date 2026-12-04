// Detached FontFace data is loaded beforehand. A visible screen owns the registration, not the package.
const faces=new WeakMap();let serial=0;
export async function typeface(media){
  if(!media?.blob||!globalThis.FontFace)return null;
  const blob=media.blob;
  if(!faces.has(blob))faces.set(blob,(async()=>{
    const name=`GoldDOSFace${++serial}`,face=new FontFace(name,await blob.arrayBuffer());
    await face.load();return {name,face,users:0};
  })().catch(()=>null));
  const rec=await faces.get(blob);if(!rec)return null;
  let live=false;
  return {apply(el){if(!live){live=true;if(!rec.users++)document.fonts.add(rec.face);}el.style.setProperty('--gd-config-font',rec.name);},
    dispose(){if(live){live=false;if(--rec.users===0)document.fonts.delete(rec.face);}}};
}
