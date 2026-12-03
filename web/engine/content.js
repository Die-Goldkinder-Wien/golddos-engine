import { loadContracts } from '../contracts/validate.js';
import { EngineError, requireThat, diagnostic, ptr } from './diagnostics.js';
import { parseDocument } from './json.js';

const PATH = /^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/;
const kinds = ['game', 'chapter', 'scene', 'profile', 'location', 'event'];
const profiles = ['production', 'prototype', 'development'];
const own = (map, key) => Object.hasOwn(map, key);
function freezeJSON(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freezeJSON);
    Object.freeze(value);
  }
  return value;
}

export function packageURL(root, relative) {
  requireThat(typeof relative === 'string' && PATH.test(relative), 'PATH.INVALID', 'Expected a path inside the content root.');
  return new URL(relative, root);
}

export async function openPackage(root, options = {}) {
  const contracts = options.contracts ?? await loadContracts();
  const base = new URL(root, globalThis.document?.baseURI);
  requireThat(/^https?:$/.test(base.protocol) && base.pathname.endsWith('/') && !base.search && !base.hash,
    'PATH.ROOT', 'Content root must be an HTTP directory URL ending in /.');
  const mode = options.mode ?? 'production';
  requireThat(profiles.includes(mode), 'VALIDATION.PROFILE', 'Unknown validation profile.');
  const fetcher = options.fetcher ?? fetch;
  let manifest;
  const where = (file, ref, pointer = '') => ({
    ...(manifest && { packageId: manifest.packageId, revision: manifest.revision }), file, ...(ref && { ref }), pointer
  });
  async function read(file, binary = false) {
    let response;
    try { response = await fetcher(packageURL(base, file), { redirect: 'error', credentials: 'same-origin' }); }
    catch { throw new EngineError('LOAD.UNAVAILABLE', 'Resource could not be fetched.', where(file)); }
    requireThat(response.ok, 'LOAD.UNAVAILABLE', `Resource returned HTTP ${response.status}.`, where(file));
    let data;
    try { data = binary ? await response.blob() : await response.text(); }
    catch { throw new EngineError('LOAD.INVALID', 'Unreadable resource.', where(file)); }
    return binary ? data : parseDocument(data, where(file));
  }
  manifest = freezeJSON(await read('manifest.json'));
  contracts.check('manifest', manifest, where('manifest.json'));
  contracts.compatible(manifest, where('manifest.json'));
  requireThat(options.expectedRevision === undefined || manifest.revision === options.expectedRevision,
    'REVISION.MISMATCH', 'The published manifest does not identify the requested revision.', where('manifest.json', null, '/revision'));
  const { definitions, locales } = manifest;
  const at = (ref, pointer = '') => where(definitions[ref], ref, pointer);
  function reference(ref, expected, source) {
    requireThat(ref.split(':')[0] === expected, 'REF.TYPE', `Expected ${expected}, found ${ref}.`, source);
    requireThat(own(definitions, ref), 'REF.MISSING', `Unknown ${ref}.`, source);
  }
  for (const ref of Object.keys(definitions)) {
    requireThat(kinds.includes(ref.split(':')[0]), 'SCHEMA.KIND', `Unsupported definition ${ref}.`, where('manifest.json', null, `/definitions/${ptr(ref)}`));
  }
  reference(manifest.entryGame, 'game', where('manifest.json', null, '/entryGame'));
  const registry = await read(manifest.assetRegistry);
  const warnings = new Map();
  contracts.check('assets', registry, where(manifest.assetRegistry));
  for (const tag of [...Object.keys(locales.files), locales.default]) {
    let valid = false;
    try { valid = Intl.getCanonicalLocales(tag)[0] === tag; } catch { /* diagnostic below */ }
    requireThat(valid, 'LOCALE.TAG', `Expected a canonical BCP 47 tag: ${tag}.`, where('manifest.json', null, '/locales'));
  }
  requireThat(own(locales.files, locales.default), 'LOCALE.DEFAULT', 'Default language has no resource.', where('manifest.json', null, '/locales/default'));
  const language = own(locales.files, options.language ?? '') ? options.language : locales.default;
  const strings = new Map();
  for (const tag of new Set([language, locales.default])) {
    const table = await read(locales.files[tag]);
    contracts.check('strings', table, where(locales.files[tag]));
    strings.set(tag, table);
  }
  function text(key, source) {
    for (const table of strings.values()) if (own(table, key)) return table[key];
    throw new EngineError('LOCALE.MISSING', `Missing text key ${key}.`, source);
  }
  text('engine.completed', where(locales.files[locales.default], undefined, '/engine.completed'));
  function assetRef(ref, source) {
    requireThat(own(registry, ref), 'REF.MISSING', `Unknown asset ${ref}.`, source);
  }
  const assets = new Map();
  async function resolveAsset(ref, source) {
    assetRef(ref, source);
    if (!assets.has(ref)) assets.set(ref, (async () => {
      const { variants } = registry[ref];
      for (const tag of new Set([language, locales.default, undefined])) {
        for (const v of variants.filter(v => v.language === tag)) {
          try { return { id: ref, path: v.path, blob: await read(v.path, true), placeholder: false }; }
          catch (error) { if (error.diagnostic?.code !== 'LOAD.UNAVAILABLE') throw error; }
        }
      }
      if (mode !== 'production') {
        warnings.set(ref, { code: 'ASSET.PLACEHOLDER', category: 'asset', severity: 'warning',
          message: `Using a development placeholder for ${ref}.`, ...where(manifest.assetRegistry, ref, `/${ptr(ref)}/variants`) });
        return { id: ref, placeholder: true };
      }
      throw new EngineError('ASSET.REQUIRED', `No usable production image for ${ref}.`, where(manifest.assetRegistry, ref, `/${ptr(ref)}/variants`));
    })().catch(error => { assets.delete(ref); throw error; }));
    return assets.get(ref);
  }
  const loaded = new Map();
  function checkCall(call, role, source) {
    contracts.checkCall(call, role, source);
    requireThat(own(manifest.requires.capabilities, call.type), 'CAPABILITY.UNDECLARED', `Declare ${call.type} in the manifest.`, source);
  }
  function links(doc, ref) {
    const link = (target, kind, p) => reference(target, kind, at(ref, p));
    if (doc.kind === 'game' || doc.kind === 'chapter') {
      const lists = doc.kind === 'game' ? [['chapters','chapter','entryChapter']] :
        [['scenes','scene','entryScene'], ['profiles','profile','entryProfile']];
      for (const [key, kind, entry] of lists) {
        doc[key].forEach((value, i) => link(value, kind, `/${key}/${i}`));
        requireThat(doc[key].includes(doc[entry]), 'REF.MEMBERSHIP', `Entry must belong to ${key}.`, at(ref, `/${entry}`));
      }
    } else if (doc.kind === 'profile') {
      link(doc.chapter, 'chapter', '/chapter'); link(doc.scene, 'scene', '/scene');
    } else if (doc.kind === 'location') {
      assetRef(doc.background, at(ref, '/background'));
    } else if (doc.kind === 'scene') {
      link(doc.location, 'location', '/location');
      text(doc.title, at(ref, '/title'));
      const ids = new Set();
      doc.objects.forEach((obj, i) => {
        const path = `/objects/${i}`;
        requireThat(!ids.has(obj.id), 'ID.DUPLICATE', `Duplicate instance ${obj.id}.`, at(ref, `${path}/id`));
        ids.add(obj.id);
        assetRef(obj.asset, at(ref, `${path}/asset`)); text(obj.label, at(ref, `${path}/label`));
        if (obj.when) checkCall(obj.when, 'condition', at(ref, `${path}/when`));
        checkCall(obj.action, 'action', at(ref, `${path}/action`));
        for (const field of ['event', 'scene']) if (own(obj.action.params, field)) {
          link(obj.action.params[field], field, `${path}/action/params/${field}`);
        }
      });
    } else if (doc.kind === 'event') {
      doc.effects.forEach((effect, i) => checkCall(effect, 'effect', at(ref, `/effects/${i}`)));
    }
  }
  async function definition(ref) {
    requireThat(own(definitions, ref), 'REF.MISSING', `Unknown ${ref}.`, where('manifest.json', null, '/definitions'));
    if (!loaded.has(ref)) loaded.set(ref, (async () => {
      const doc = await read(definitions[ref]), kind = ref.split(':')[0];
      contracts.check(kind, doc, at(ref));
      requireThat(`${doc.kind}:${doc.id}` === ref, 'ID.MISMATCH', 'Definition identity differs from its manifest key.', at(ref, '/id'));
      links(doc, ref);
      return freezeJSON(doc);
    })().catch(error => { loaded.delete(ref); throw error; }));
    return loaded.get(ref);
  }
  const game = await definition(manifest.entryGame);
  const flag = (chapter, key, source) => requireThat(own(chapter.flags, key), 'STATE.UNKNOWN', `Undeclared chapter flag ${key}.`, source);
  async function entry(chapterRef = game.entryChapter, profileRef, selectedScene) {
    requireThat(game.chapters.includes(chapterRef), 'ENTRY.CHAPTER', 'Chapter is not registered by the game.');
    const chapter = await definition(chapterRef);
    profileRef ??= chapter.entryProfile;
    requireThat(chapter.profiles.includes(profileRef), 'ENTRY.PROFILE', 'Profile is not registered by the chapter.', at(chapterRef, '/profiles'));
    const profile = await definition(profileRef);
    requireThat(profile.chapter === chapterRef && chapter.scenes.includes(profile.scene) &&
      (!selectedScene || selectedScene === profile.scene) && (profileRef !== chapter.entryProfile || profile.scene === chapter.entryScene),
      'ENTRY.CONTEXT', 'Profile does not initialise the requested scene/chapter.', at(profileRef, '/scene'));
    Object.keys(profile.flags).forEach(key => flag(chapter, key, at(profileRef, `/flags/${ptr(key)}`)));
    return { chapter, profile };
  }
  async function prepareScene(chapter, sceneRef) {
    requireThat(chapter.scenes.includes(sceneRef), 'REF.MEMBERSHIP', `Scene ${sceneRef} is outside this chapter.`);
    const scene = await definition(sceneRef), location = await definition(scene.location);
    const events = new Map();
    for (const [i, obj] of scene.objects.entries()) {
      const source = at(sceneRef, `/objects/${i}/action/params/scene`);
      if (obj.when) flag(chapter, obj.when.params.key, at(sceneRef, `/objects/${i}/when/params/key`));
      if (obj.action.type === 'core:transition') requireThat(chapter.scenes.includes(obj.action.params.scene),
        'REF.MEMBERSHIP', 'Exit target is outside this chapter.', source);
      if (obj.action.type === 'core:run-event') {
        const ref = obj.action.params.event, event = await definition(ref);
        event.effects.forEach((e, j) => flag(chapter, e.params.key, at(ref, `/effects/${j}/params/key`)));
        events.set(ref, event);
      }
    }
    const media = new Map();
    await Promise.all([...new Set([location.background, ...scene.objects.map(o => o.asset)])].map(async id => media.set(id, await resolveAsset(id))));
    return { scene, location, events, media };
  }
  async function gameplaySignature() {
    // Conservative v1: even presentation edits inside a definition may require reset.
    // Localisation tables and media are intentionally outside this signature.
    const refs = Object.keys(definitions).sort();
    const docs = [];
    for (const ref of refs) docs.push(await definition(ref));
    return JSON.stringify([manifest.packageId, manifest.entryGame, refs, docs]);
  }
  function retainMedia(media) {
    for (const id of assets.keys()) if (!media.has(id)) assets.delete(id);
  }
  return { manifest, game, language, contracts, definition, entry, prepareScene, resolveAsset, retainMedia, text,
    gameplaySignature, diagnostics: () => structuredClone([...warnings.values()]) };
}

/** Read-only whole-package preflight; stops at the first blocker. No renderer required. */
export async function validatePackage(root, options = {}) {
  const report = { scope: 'package', profile: options.mode ?? 'production', status: 'pending', diagnostics: [] };
  try {
    const pkg = await openPackage(root, options);
    report.packageId = pkg.manifest.packageId; report.revision = pkg.manifest.revision;
    await pkg.gameplaySignature();
    for (const ref of pkg.game.chapters) {
      const { chapter } = await pkg.entry(ref);
      for (const profile of chapter.profiles) await pkg.entry(ref, profile);
      for (const scene of chapter.scenes) pkg.retainMedia((await pkg.prepareScene(chapter, scene)).media);
    }
    report.diagnostics.push(...pkg.diagnostics()); report.status = 'passed';
  } catch (error) { report.status = 'failed'; report.diagnostics.push(diagnostic(error)); }
  return report;
}
