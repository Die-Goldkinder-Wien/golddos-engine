import { button } from './menu.js';

/** One scene-owned native modal. Media and the world camera never share input handlers. */
export function inspectionPanel(panel,images,models,label,menu) {
  const dialog=document.createElement('dialog');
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
    const h=document.createElement('h2'), description=document.createElement('p'), actions=document.createElement('div');
    h.textContent=page.title;description.textContent=page.text;dialog.setAttribute('aria-label',page.title);
    dialog.replaceChildren(h,description); actions.className='view-actions';
    const pose={yaw:0,pitch:0,zoom:1};
    if(page.image){
      const canvas=document.createElement('canvas'), ctx=canvas.getContext('2d');
      canvas.width=480;canvas.height=320;canvas.className='inspection-media';
      canvas.setAttribute('role','img');canvas.setAttribute('aria-label',page.text);dialog.append(canvas);
      const tools=document.createElement('div');tools.className='view-actions';
      const notice=document.createElement('p');notice.setAttribute('aria-live','polite');
      function turn(x,y,z){pose.yaw=(pose.yaw+x)%360;pose.pitch=Math.max(-85,Math.min(85,pose.pitch+y));pose.zoom=Math.min(2,Math.max(.5,pose.zoom*z));redraw();}
      const left=button(label('turnLeft'),()=>turn(-30,0,1)),right=button(label('turnRight'),()=>turn(30,0,1));
      const up=button(label('tiltUp'),()=>turn(0,-20,1)), down=button(label('tiltDown'),()=>turn(0,20,1));
      tools.append(left,right,up,down,button(label('zoomIn'),()=>turn(0,0,1.25)),button(label('zoomOut'),()=>turn(0,0,.8)));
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
        if(!e.isPrimary||e.button!==0||canvas.dataset.mode!=='3d')return;
        drag=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId);
      };
      canvas.onpointermove=e=>{if(!drag||!e.isPrimary)return;const [x,y]=drag;drag=[e.clientX,e.clientY];turn(e.clientX-x,e.clientY-y,1);};
      canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=()=>{drag=undefined;};
      dialog.append(tools,notice);redraw();
    }
    if(!page.choices.length)actions.append(button(label('viewDone'),()=>respond(null)));
    else for(const c of page.choices)actions.append(button(c.label,()=>respond(c.id)));
    actions.append(button(label('viewCancel'),cancel),button(label('open'),menu));
    dialog.append(actions);dialog.oncancel=e=>{e.preventDefault();cancel();};
    dialog.showModal();actions.firstElementChild.focus({preventScroll:true});
  }
  return {show,refresh:()=>redraw(),dispose:close};
}
