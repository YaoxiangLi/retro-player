import {transaction, read} from './database.js';

const KiB = 1024;
const biosSizes = new Map([
  ['bios7.bin', [16 * KiB]], ['bios9.bin', [4 * KiB]],
  ['firmware.bin', [128, 256, 512].map(size => size * KiB)],
  ['dsi_bios7.bin', [64 * KiB]], ['dsi_bios9.bin', [64 * KiB]],
  ['dsi_firmware.bin', [128 * KiB]],
]);
export const requiredBIOS = ['bios7.bin', 'bios9.bin', 'firmware.bin'];
export const optionalBIOS = ['dsi_bios7.bin', 'dsi_bios9.bin', 'dsi_firmware.bin', 'dsi_nand.bin', 'dsi_sd_card.bin'];

export async function importBIOS(file) {
  const name = file.name.toLowerCase();
  if (![...requiredBIOS, ...optionalBIOS].includes(name)) throw new Error('Unrecognized BIOS or firmware filename.');
  const sizes = biosSizes.get(name);
  if (sizes && !sizes.includes(file.size)) {
    throw new Error(name + ' must be ' + sizes.map(size => size / KiB + ' KiB').join(' or ') + '.');
  }
  if (!sizes && file.size < 512) throw new Error('The disk image is too small.');
  const bytes = await file.arrayBuffer();
  return transaction('bios', 'readwrite', (tx, finish) => {
    tx.objectStore('bios').put(bytes, name);
    finish(name);
  });
}
export function listBIOS() { return read('bios', 'getAllKeys'); }
export async function getBIOS(name) {
  const stored = await read('bios', 'get', name);
  return stored instanceof ArrayBuffer ? new Blob([stored]) : stored;
}

