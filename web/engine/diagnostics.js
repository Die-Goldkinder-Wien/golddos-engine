/** Transport-safe failure. Locations always name the referring document. */
export class EngineError extends Error {
  constructor(code, message, where = {}) {
    super(message);
    this.diagnostic = { code, category: code.split('.')[0].toLowerCase(), severity: 'error', message, ...where };
  }
}

export function requireThat(ok, code, message, where) {
  if (!ok) throw new EngineError(code, message, where);
}

export function diagnostic(error) {
  return error instanceof EngineError ? error.diagnostic :
    { code: 'ENGINE.INTERNAL', category: 'engine', severity: 'error', message: 'Unexpected Engine failure.' };
}

export const ptr = key => String(key).replaceAll('~', '~0').replaceAll('/', '~1');
