// This original cartridge repeatedly sends the first SRAM byte over the actual
// multiplayer serial registers. Each console records its peer's byte at offset 1.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {openGbaLink} from '../../js/link/gba.mjs';

const rom = Buffer.alloc(4096);
rom.writeUInt32LE(0xea00002e); // Boot at 0xc0, past the cartridge header
rom.write('SERIAL SAVE', 0xa0);
rom[0xb2] = 0x96;
let checksum = -0x19;
for (let i = 0xa0; i < 0xbd; i++) checksum -= rom[i];
rom[0xbd] = checksum & 255;
const program = [
  0xe3a00301, // r0 = 0x04000000, display I/O
  0xe2801e12, // r1 = 0x04000120, multiplayer serial I/O
  0xe3a0240e, // r2 = 0x0e000000, cartridge SRAM
  0xe3a03a02, // r3 = 0x2000, multiplayer mode
  0xe3833003, // Use 256 kbit/s
  0xe3a04000, // r4 = 0
  0xe1c141b4, // Clear RCNT at +0x14 to select serial mode
  0xe1c130b8, // Store mode in SIOCNT
  0xe1d050b6, // Wait until VBlank
  0xe35500a0,
  0x3afffffc,
  0xe1c130b8, // Refresh multiplayer mode to read hardware player ID
  0xe1d160b8, // Read SIOCNT
  0xe3160034, // Master has ID zero and SI clear
  0x01d170b2, // Master reads slave word at +2
  0x11d170b0, // Slave reads master word at +0
  0xe35700ff, // Ignore disconnected/invalid values
  0x35c27001, // Record received byte when below 255
  0xe5d25000, // Read this player's transmit byte
  0xe1c150ba, // Write SIOMLT_SEND
  0xe3160034,
  0x03835080, // Master sets START bit
  0x01c150b8,
  0xe1d050b6, // Wait until VBlank ends
  0xe35500a0,
  0x2afffffc,
  0xeaffffec, // Repeat from VBlank wait
];
program.forEach((word, index) => rom.writeUInt32LE(word, 0xc0 + index * 4));
rom.write('SRAM_V113', 0x200);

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
