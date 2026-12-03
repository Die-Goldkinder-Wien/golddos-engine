/** All theme values come from the versioned allowlisted HUD schema. */
export function configureHud(panel, title, canvas, controls, status, pkg) {
  const config = pkg.game.hud ?? {};
  for (const token of ['font','text','surface','accent']) if (config[token]) {
    panel.style.setProperty(`--hud-${token}`, config[token]);
  }
  const dialog = document.createElement('dialog');
  dialog.dataset.position = config.dialogue ?? 'below';
  panel.className = 'game-hud';
  panel.append(title, ...(config.controls === 'above' ? [controls,canvas] : [canvas,controls]), status, dialog);
  return function show(line, respond, cancel) {
    if (!line) { if (dialog.open) dialog.close(); dialog.replaceChildren(); return; }
    const speaker = document.createElement('strong'), text = document.createElement('p'), actions = document.createElement('div');
    speaker.textContent = line.speaker; text.textContent = line.text;
    dialog.setAttribute('aria-label', line.speaker);
    text.id = 'active-dialogue-line'; dialog.setAttribute('aria-describedby',text.id);
    function button(label, fn) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
      b.addEventListener('click',fn); actions.append(b);
    }
    if (line.choices.length) for (const c of line.choices) button(c.label,()=>respond(c.id));
    else button(pkg.text('engine.next'),()=>respond(null));
    button(pkg.text('engine.cancel'),cancel);
    dialog.oncancel = e=>{ e.preventDefault(); cancel(); };
    dialog.replaceChildren(speaker,text,actions); dialog.showModal();
    actions.firstElementChild.focus({preventScroll:true});
  };
}
