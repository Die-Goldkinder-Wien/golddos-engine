import { button,part,identify } from './gui-elements.js';

/** One scene-owned native modal. Media and the world camera never share input handlers. */
export function inspectionPanel(panel,images,models,label,menu) {
  const dialog=part(document.createElement('dialog'),'view');
  dialog.className='inspection-panel';
  let redraw=()=>{};
  function close() {
    redraw=()=>{};
    if(dialog.open)dialog.close();
    dialog.replaceChildren();dialog.remove();
  }
  function show(page,respond,cancel) {
    if(!page){close();return;}
    panel.append(dialog);
    dialog.dataset.id=page.ref;dialog.dataset.page=page.page;
    const h=document.createElement('h2'), description=document.createElement('p'), actions=document.createElement('div');
    h.textContent=page.title;description.textContent=page.text;dialog.setAttribute('aria-label',page.title);
    dialog.replaceChildren(h,description);actions.className='view-actions';part(actions,'view-actions');part(h,'view-heading');part(description,'view-text');
    const pose={yaw:0,pitch:0,zoom:1};
    if(page.image){
      const canvas=document.createElement('canvas'), ctx=canvas.getContext('2d');
      canvas.width=480;canvas.height=320;canvas.className='inspection-media';part(canvas,'view-media');
      canvas.setAttribute('role','img');canvas.setAttribute('aria-label',page.text);dialog.append(canvas);
      const tools=part(document.createElement('div'),'view-tools');tools.className='view-actions';
      const notice=document.createElement('p');notice.setAttribute('aria-live','polite');
      function turn(x,y,z){pose.yaw=(pose.yaw+x)%360;pose.pitch=Math.max(-85,Math.min(85,pose.pitch+y));pose.zoom=Math.min(2,Math.max(.5,pose.zoom*z));redraw();}
      const left=button(label('turnLeft'),()=>turn(-30,0,1),'left'),right=button(label('turnRight'),()=>turn(30,0,1),'right');
      const up=button(label('tiltUp'),()=>turn(0,-20,1),'up'), down=button(label('tiltDown'),()=>turn(0,20,1),'down');
      tools.append(left,right,up,down,button(label('zoomIn'),()=>turn(0,0,1.25),'zoom-in'),button(label('zoomOut'),()=>turn(0,0,.8),'zoom-out'));
      redraw=()=>{
        const model=page.model && models?.image(page.model,canvas.width,canvas.height,pose);
        ctx.clearRect(0,0,canvas.width,canvas.height);
        if(model)ctx.drawImage(model,0,0);
        else {
          const img=images.get(page.image);
          if(img){const k=Math.min(canvas.width/img.width,canvas.height/img.height)*pose.zoom;
            ctx.drawImage(img,(canvas.width-img.width*k)/2,(canvas.height-img.height*k)/2,img.width*k,img.height*k);}
          else{ctx.fillStyle='#d37add';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#191321';ctx.fillText(page.image,8,22);}
        }
        canvas.dataset.mode=model?'3d':'2d';
        for(const b of [left,right,up,down])b.hidden=!model;
        const message=page.model&&!model?label(`graphics.${models?.status()==='full'?'asset':models?.status()??'unsupported'}`):'';
        if(notice.textContent!==message)notice.textContent=message;
      };
      let drag;canvas.onpointerdown=e=>{
        if(!e.isPrimary||e.button!==0)return;
        drag={id:e.pointerId,x:e.clientX,y:e.clientY,lastX:e.clientX,lastY:e.clientY,moved:false};canvas.setPointerCapture(e.pointerId);
      };
      canvas.onpointermove=e=>{
        if(drag?.id!==e.pointerId)return;drag.moved||=Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>5;
        if(drag.moved&&canvas.dataset.mode==='3d')turn(e.clientX-drag.lastX,e.clientY-drag.lastY,1);
        drag.lastX=e.clientX;drag.lastY=e.clientY;
      };
      canvas.onpointerup=e=>{
        if(drag?.id!==e.pointerId)return;const tap=!drag.moved&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<=5;drag=undefined;
        if(tap){
          const box=canvas.getBoundingClientRect(),s=Math.min(box.width/canvas.width,box.height/canvas.height),w=canvas.width*s,h=canvas.height*s;
          const x=(e.clientX-box.x-(box.width-w)/2)/w,y=(e.clientY-box.y-(box.height-h)/2)/h;
          const c=page.choices.find(({area:a})=>a&&x>=a[0]&&x<=a[0]+a[2]&&y>=a[1]&&y<=a[1]+a[3]);
          if(c)respond(c.id);
        }
      };
      canvas.onpointercancel=canvas.onlostpointercapture=()=>{drag=undefined;};
      dialog.append(tools,notice);redraw();
    }
    if(page.input){
      const form=part(document.createElement('form'),'view-form'),l=document.createElement('label'),input=document.createElement('input'),submit=identify(document.createElement('button'),'submit');
      l.textContent=page.input.label;input.maxLength=128;input.required=true;input.autocomplete='off';l.append(input);submit.type='submit';submit.textContent=page.input.submit;
      form.append(l,submit);form.onsubmit=e=>{e.preventDefault();respond({input:input.value});};dialog.append(form);
    }
    if(!page.choices.length&&!page.input)actions.append(button(label('viewDone'),()=>respond(null),'done'));
    for(const c of page.choices)actions.append(button(c.label,()=>respond(c.id),c.id));
    actions.append(button(label('viewCancel'),cancel,'cancel'),button(label('open'),e=>menu(undefined,e.currentTarget),'menu'));
    dialog.append(actions);dialog.oncancel=e=>{e.preventDefault();cancel();};
    dialog.showModal();(dialog.querySelector('input')??actions.firstElementChild).focus({preventScroll:true});
  }
  return {show,refresh:()=>redraw(),dispose:close};
}
