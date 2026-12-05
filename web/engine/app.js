import { createEngine } from './runtime.js';
import { createPresentation } from './render.js';
import { diagnostic } from './diagnostics.js';

const feedback = document.querySelector('#feedback');
const mount = document.querySelector('#game');
const query = new URL(location.href).searchParams;
const presentation=createPresentation(mount,feedback,{onMount(pkg){
  document.title=pkg.webMetadata.tabTitle;
  document.documentElement.lang=pkg.language;
}});
const engine = createEngine({presentation,language:query.get('lang')??undefined});
document.addEventListener('visibilitychange',()=>engine.setBackground(document.hidden));
engine.setBackground(document.hidden);
try {
  const chapter = query.get('chapter') ?? undefined;
  await engine.enter(new URL(mount.dataset.contentRoot ?? './content/', document.baseURI), { chapter, mainMenu:true });
} catch (error) {
  const d = diagnostic(error);feedback.textContent=`${d.code}: ${d.message} `;
  const retry=document.createElement('button');retry.type='button';
  retry.textContent=(document.documentElement.lang==='de'||navigator.language.startsWith('de'))?'Erneut versuchen':'Retry';
  retry.onclick=()=>location.reload();feedback.append(retry);
}
