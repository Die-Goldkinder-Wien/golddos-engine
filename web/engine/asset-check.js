import {requireThat} from './diagnostics.js';

// Lightweight content checks before decode. Device/browser decoding is still exercised by release tests.
export async function checkAsset(blob,path,category,where,limit){
  requireThat(!limit||blob.size<=limit,'BUDGET.ASSET','Resource exceeds the configured byte budget.',where);
  const b=new Uint8Array(await blob.slice(0,1024).arrayBuffer()),header=new TextDecoder().decode(b);
  const ext=path.split('.').at(-1).toLowerCase();
  const valid=category==='model'?ext==='glb':category==='font'?
    (ext==='woff2'&&header.startsWith('wOF2'))||(ext==='woff'&&header.startsWith('wOFF'))||
    (ext==='otf'&&header.startsWith('OTTO'))||(ext==='ttf'&&b[0]===0&&b[1]===1&&b[2]===0&&b[3]===0):category==='audio'?
    (ext==='wav'&&header.startsWith('RIFF')&&header.slice(8,12)==='WAVE')||
    (ext==='ogg'&&header.startsWith('OggS'))||(ext==='mp3'&&(header.startsWith('ID3')||b[0]===255&&(b[1]&224)===224)):
    (ext==='svg'&&/^(?:\s|<\?xml[^?]*\?>|<!--[\s\S]*?-->)*<svg[\s>]/.test(header))||
    (ext==='png'&&b[0]===137&&header.slice(1,4)==='PNG')||(['jpg','jpeg'].includes(ext)&&b[0]===255&&b[1]===216)||
    (ext==='webp'&&header.startsWith('RIFF')&&header.slice(8,12)==='WEBP')||(ext==='gif'&&header.startsWith('GIF8'));
  requireThat(valid,'ASSET.FORMAT',`Resource does not match the supported ${category} format.`,where);
}
