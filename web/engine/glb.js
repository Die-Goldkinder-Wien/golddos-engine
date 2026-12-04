import { requireThat } from './diagnostics.js';

/** Portable GLB 2.0 subset. Validate container and resource boundaries without a GPU. */
export function checkGlb(buffer, where) {
  const d = new DataView(buffer);
  const valid = (ok, message) => requireThat(ok, 'MODEL.INVALID', message, where);
  valid(d.byteLength >= 20 && d.getUint32(0,true) === 0x46546c67 && d.getUint32(4,true) === 2, 'Expected a binary glTF 2.0 model.');
  valid(d.getUint32(8,true) === d.byteLength, 'Incorrect GLB file length.');
  let doc, bin, offset=12;
  while (offset < d.byteLength) {
    valid(offset+8 <= d.byteLength,'Incomplete GLB chunk.');
    const length=d.getUint32(offset,true), type=d.getUint32(offset+4,true);
    valid(length%4 === 0 && offset+8+length <= d.byteLength,'Invalid GLB chunk length.');
    if (type === 0x4e4f534a && offset === 12) {
      try { doc=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,offset+8,length))); }
      catch { valid(false,'Invalid GLB JSON chunk.'); }
    } else if (type === 0x004e4942 && bin === undefined) bin=length;
    else valid(false,'Unsupported or duplicate GLB chunk.');
    offset+=8+length;
  }
  valid(doc?.asset?.version === '2.0' && Array.isArray(doc.meshes) && doc.meshes.length>0, 'GLB must contain a mesh.');
  valid(Array.isArray(doc.buffers) && doc.buffers.length===1 && doc.buffers[0] && typeof doc.buffers[0]==='object' && !('uri' in doc.buffers[0]) &&
    bin !== undefined && Number.isInteger(doc.buffers[0].byteLength) && doc.buffers[0].byteLength>0 &&
    doc.buffers[0].byteLength<=bin, 'Model buffers must be embedded in the binary chunk.');
  valid(Array.isArray(doc.images ?? []) && (doc.images ?? []).every(i=>i && typeof i==='object' && !('uri' in i) && Number.isInteger(i.bufferView) &&
    ['image/png','image/jpeg','image/webp'].includes(i.mimeType)), 'Use embedded PNG, JPEG or WebP textures.');
  valid(Array.isArray(doc.extensionsUsed??[]) && Array.isArray(doc.extensionsRequired??[]),'Invalid extension declarations.');
  const extensions=[...(doc.extensionsUsed ?? []),...(doc.extensionsRequired ?? [])];
  requireThat(extensions.every(x=>x==='KHR_materials_unlit'), 'MODEL.FEATURE', 'Use core GLB materials or KHR_materials_unlit; external decoders are not installed.', where);
  return buffer;
}
