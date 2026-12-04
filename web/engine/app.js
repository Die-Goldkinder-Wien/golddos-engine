import { createEngine } from './runtime.js';
import { createPresentation } from './render.js';
import { diagnostic } from './diagnostics.js';

const feedback = document.querySelector('#feedback');
const mount = document.querySelector('#game');
const query = new URL(location.href).searchParams;
const engine = createEngine({ presentation: createPresentation(mount, feedback), language:query.get('lang') ?? undefined });
try {
  const chapter = query.get('chapter') ?? undefined;
  await engine.enter(new URL(mount.dataset.contentRoot ?? './content/', document.baseURI), { chapter, mainMenu:true });
} catch (error) {
  const d = diagnostic(error); feedback.textContent = `${d.code}: ${d.message}`;
}
