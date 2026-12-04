// Public styling hooks are intentionally independent of text, tag order and locale.
export function part(el,name){el.dataset.ui=name;return el;}
export function identify(el,id){if(id)el.dataset.id=id;return el;}
export function button(text,invoke,id){
  const b=identify(document.createElement('button'),id);b.type='button';b.textContent=text;b.onclick=invoke;return b;
}
export function decorate(b,id,definition,icon){
  identify(b,id);
  if(definition.command)b.dataset.command=definition.command;
  const src=definition.icon&&icon?.(definition.icon);
  if(src){
    const img=part(document.createElement('img'),'button-icon');img.alt='';img.src=src;b.prepend(img);
  }
  return b;
}
