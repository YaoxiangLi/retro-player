import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {openGbaLink} from '../../js/link/gba.mjs';

import serialCartridge from './cartridge.cjs';
const rom = serialCartridge();

const saves = [new Uint8Array(32768), new Uint8Array(32768)];
saves[0][0] = 0x42;
saves[1][0] = 0x73;
const wasmModule = await WebAssembly.compile(await readFile(new URL('../../vendor/mgba-link/mgba-splitscreen-web.wasm', import.meta.url)));
const session = await openGbaLink({rom, saves, wasmModule});
let checkpoints;
try {
  for (let i = 0; i < 100; i++) session.step();
  checkpoints = [session.checkpoint(0), session.checkpoint(1)];
  assert.deepEqual([...checkpoints[0].slice(0, 2)], [0x42, 0x73]);
  assert.deepEqual([...checkpoints[1].slice(0, 2)], [0x73, 0x42]);
  const center = (80 * 240 + 120) * 4;
  assert.deepEqual([...session.pixels(0).slice(center,center+4)],[255,0,0,255]);
  assert.deepEqual([...session.pixels(1).slice(center,center+4)],[0,255,0,255]);
  assert.equal(saves[0][1], 0);
  assert.equal(saves[1][1], 0);
} finally {
  session.close();
}
const restored = await openGbaLink({rom, saves: checkpoints, wasmModule});
try {
  for (const player of [0, 1]) assert.deepEqual(restored.checkpoint(player), checkpoints[player]);
} finally {
  restored.close();
}
console.log('Verified two-way GBA serial transfer, isolated save checkpoints and restore.');
