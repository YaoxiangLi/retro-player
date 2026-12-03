// Supply a local checkout of josepilas/pilas-melonds at the commit in HANDOFF.md.
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {openDsLink} from '../../js/link/nds.mjs';
import ds from '../player-nds.cjs';
const root = resolve(process.argv[2]);
const source = await readFile(resolve(root,'pilas-melonds-core.js'),'utf8');
const {default:createCore} = await import('data:text/javascript;base64,' + Buffer.from(source.replaceAll('import.meta.url',JSON.stringify(pathToFileURL(resolve(root,'pilas-melonds-core.js')).href))).toString('base64'));
const options = {wasmBinary:await readFile(resolve(root,'pilas-melonds-core.wasm'))};
const room = await openDsLink({createCore,options,rom:ds.cartridge()});
try {
  for(let i=0;i<90;i++) room.step();
  for(const i of [0,1]) {
    const frame = room.pixels(i);
    assert.equal(frame.length,256*384*4);
    assert.ok(frame.some((value,p)=>p%4===0 && value>180 && frame[p+1]<75 && frame[p+2]<75));
  }
  console.log('Two DS consoles independently rendered a homebrew framebuffer. Wireless packets:',room.packetsForwarded);
} finally {room.close();}
