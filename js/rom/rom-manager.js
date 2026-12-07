import {systems} from '../core/system-registry.js';
import {transaction, read} from '../storage/database.js';

export async function importROM(file) {
  const extension = file.name.toLowerCase().match(/\.[^.]+$/)?.[0];
  const system = systems.find(entry => entry.extensions.includes(extension));
  if (!system) throw new Error('Unrecognized cartridge format. Select a supported ROM.');
  if (system.status !== 'available') throw new Error(system.name + ' support is planned.');
  const bytes = await file.arrayBuffer();
  const header = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 512));
  const valid = system.validate(header, bytes.byteLength);
  if (!valid) throw new Error('The file does not contain a valid ' + system.name + ' cartridge header.');
  if (!globalThis.crypto?.subtle) throw new Error('Open Retro Player on HTTPS or localhost to import a ROM.');
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  const game = {
    id: system.id + '-' + hash, hash, system: system.id,
    filename: file.name, title: file.name.slice(0, -extension.length).trim() || file.name,
    size: file.size, lastPlayed: null, importedAt: Date.now(),
  };
  return transaction(['games', 'roms'], 'readwrite', (tx, finish) => {
    const games = tx.objectStore('games');
    const request = games.get(game.id);
    request.onsuccess = () => {
      if (request.result) { finish(request.result); return; }
      games.add(game);
      tx.objectStore('roms').add(new Blob([bytes], {type:'application/octet-stream'}), game.id);
      finish(game);
    };
  });
}

export function listGames() { return read('games', 'getAll'); }
export async function getROM(id) {
  const stored = await read('roms', 'get', id);
  return stored instanceof ArrayBuffer ? new Blob([stored], {type:'application/octet-stream'}) : stored;
}

export function markPlayed(id) {
  return transaction('games', 'readwrite', tx => {
    const store = tx.objectStore('games');
    const request = store.get(id);
    request.onsuccess = () => {
      if (request.result) store.put({ ...request.result, lastPlayed: Date.now() });
    };
  });
}

export function removeGame(id) {
  return transaction(['games', 'roms'], 'readwrite', tx => {
    tx.objectStore('games').delete(id);
    tx.objectStore('roms').delete(id);
  });
}

