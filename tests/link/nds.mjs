// Supply a local checkout of josepilas/pilas-melonds at the commit in HANDOFF.md.
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {openDsLink} from '../../js/link/nds.mjs';
import ds from '../player-nds.cjs';
const root = resolve(process.argv[2]);
const source = await readFile(resolve(root,'pilas-melonds-core.js'),'utf8');
const {default:createCore} = await import('data:text/javascript;base64,' + Buffer.from(source.replaceAll('import.meta.url',JSON.stringify(pathToFileURL(resolve(root,'pilas-melonds-core.js')).href))).toString('base64'));
const options = {wasmBinary:await readFile(resolve(root,'pilas-melonds-core.wasm'))};
const wirelessFixture = process.argv[3] ? await readFile(process.argv[3]) : null;
const room = await openDsLink({createCore,options,rom:wirelessFixture || ds.cartridge()});
try {
  if (wirelessFixture) {
    function step(frames) { for (let i=0; i<frames; i++) room.step(); }
    step(300);
    room.setKeys(0, 1 << 10);
    room.setKeys(1, 1 << 11);
    step(60);
    room.setKeys(0, 0);
    room.setKeys(1, 0);
    step(240);
    for (const player of [1,0]) {
      room.setKeys(player,1);
      step(60);
      room.setKeys(player,0);
      step(180);
    }
    for (const player of [0,1]) {
      const rgba = room.pixels(player);
      const rgb = Buffer.alloc(256*384*3);
      for (let i=0,p=0; p<rgb.length; i+=4,p+=3) rgb.set(rgba.subarray(i,i+3),p);
      await writeFile('ds-radio-' + player + '.ppm',Buffer.concat([Buffer.from('P6\n256 384\n255\n'),rgb]));
    }
    assert.ok(room.packetsForwarded > 0, 'The DS host must generate local-wireless frames.');
    console.log('The DS pair forwarded ' + room.packetsForwarded + ' wireless packets.');
  } else {
  for(let i=0;i<90;i++) room.step();
  for(const i of [0,1]) {
    const frame = room.pixels(i);
    assert.equal(frame.length,256*384*4);
    assert.ok(frame.some((value,p)=>p%4===0 && value>180 && frame[p+1]<75 && frame[p+2]<75));
  }
  console.log('Two DS consoles independently rendered a homebrew framebuffer. Wireless packets:',room.packetsForwarded);
  }
} finally {room.close();}
