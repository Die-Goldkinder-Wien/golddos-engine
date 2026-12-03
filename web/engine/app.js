import { createEngine } from './runtime.js';
import { createPresentation } from './render.js';
import { diagnostic } from './diagnostics.js';

const feedback = document.querySelector('#feedback');
const engine = createEngine({ presentation: createPresentation(document.querySelector('#game'), feedback) });
try {
  const chapter = new URL(location.href).searchParams.get('chapter') ?? undefined;
  await engine.enter(new URL('../content/', import.meta.url), { chapter });
} catch (error) {
  const d = diagnostic(error); feedback.textContent = `${d.code}: ${d.message}`;
}
