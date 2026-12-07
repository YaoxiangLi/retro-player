import {systems} from '../core/system-registry.js';
import {transaction, read} from '../storage/database.js';

// Keep binary values below browser IPC limits. Every part commits with the game row.
const partSize = 8 * 1024 * 1024;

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
      const roms=tx.objectStore('roms');
      if (bytes.byteLength<=partSize) {
        roms.add(bytes,game.id);
      } else {
        roms.add({format:'parts-v1',size:bytes.byteLength},game.id);
        for (let offset=0;offset<bytes.byteLength;offset+=partSize) {
          roms.add(bytes.slice(offset,offset+partSize),[game.id,offset]);
        }
      }
      finish(game);
    };
  });
}

export function listGames() { return read('games', 'getAll'); }
export async function getROM(id) {
  return transaction('roms','readonly',(tx,finish,fail)=>{
    const store=tx.objectStore('roms');
    const header=store.get(id);
    header.onsuccess=()=>{
      const stored=header.result;
      if (!stored || stored instanceof Blob) return finish(stored);
      const type={type:'application/octet-stream'};
      if (stored instanceof ArrayBuffer) return finish(new Blob([stored],type));
      if (stored.format!=='parts-v1' || !Number.isSafeInteger(stored.size) || stored.size<=0)
        return fail(Error('Invalid stored cartridge. Remove it and import it again.'));
      const parts=[];
      let offset=0;
      const cursor=store.openCursor(IDBKeyRange.bound([id,0],[id,Infinity]));
      cursor.onsuccess=()=>{
        const part=cursor.result;
        if (!part) {
          if (offset!==stored.size) return fail(Error('Incomplete cartridge. Remove it and import it again.'));
          return finish(new Blob(parts,type));
        }
        if (part.key[1]!==offset || !(part.value instanceof ArrayBuffer) ||
            part.value.byteLength!==Math.min(partSize,stored.size-offset))
          return fail(Error('Invalid cartridge part. Remove the cartridge and import it again.'));
        parts.push(part.value);
        offset+=part.value.byteLength;
        part.continue();
      };
    };
  });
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
    const roms=tx.objectStore('roms');
    roms.delete(id);
    roms.delete(IDBKeyRange.bound([id,0],[id,Infinity]));
  });
}

