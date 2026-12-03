import { createEngine } from './runtime.js';
import { createPresentation } from './render.js';
import { diagnostic } from './diagnostics.js';

const feedback = document.querySelector('#feedback');
const mount = document.querySelector('#game');
const engine = createEngine({ presentation: createPresentation(mount, feedback) });
try {
  const chapter = new URL(location.href).searchParams.get('chapter') ?? undefined;
  await engine.enter(new URL(mount.dataset.contentRoot ?? './content/', document.baseURI), { chapter });
} catch (error) {
  const d = diagnostic(error); feedback.textContent = `${d.code}: ${d.message}`;
}
