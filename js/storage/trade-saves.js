import {read, transaction} from './database.js';

const tradeKey = id => 'trade-save:' + id;
const gbaId = /^gba-[a-f0-9]{64}$/;
const saveSizes = new Set([512,8192,32768,65536,131072]);

export function validGbaSave(bytes) {
  return bytes instanceof Uint8Array && saveSizes.has(bytes.length);
}

export async function readGbaSave(id) {
  if (!gbaId.test(id)) return null;
  // The shipped EmulatorJS uses Emscripten's IDBFS mount for battery saves.
  const path = '/data/saves';
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(path);
    request.onupgradeneeded = () => request.transaction.abort();
    request.onerror = () => request.error.name === 'AbortError' ? resolve(null) : reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  if (!db) return null;
  try {
    if (!db.objectStoreNames.contains('FILE_DATA')) return null;
    return await new Promise((resolve, reject) => {
      const store = db.transaction('FILE_DATA', 'readonly').objectStore('FILE_DATA');
      const request = store.openCursor(IDBKeyRange.bound(path + '/' + id + '.', path + '/' + id + '.\uffff'));
      let latest;
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return resolve(latest ? new Uint8Array(latest.contents) : null);
        if (/\.(?:srm|sav)$/i.test(cursor.key) && validGbaSave(cursor.value.contents) &&
            (!latest || cursor.value.timestamp > latest.timestamp)) latest = cursor.value;
        cursor.continue();
      };
    });
  } finally { db.close(); }
}

export function tradeProgress(id) {
  return read('settings', 'get', tradeKey(id));
}

export function tradeBackup(id) {
  return read('settings', 'get', 'trade-backup:' + id);
}

export async function tradeAvailability(id) {
  const [pending, backup] = await Promise.all([
    read('settings', 'getKey', tradeKey(id)), read('settings', 'getKey', 'trade-backup:' + id)
  ]);
  return {pending:Boolean(pending),hasBackup:Boolean(backup)};
}

export function storeTradeProgress(id, bytes) {
  if (!gbaId.test(id) || !validGbaSave(bytes)) throw Error('The linked save is invalid.');
  const progress = {bytes, token:crypto.randomUUID()};
  return transaction('settings', 'readwrite', tx => tx.objectStore('settings').put(progress, tradeKey(id)));
}

export function backupBeforeTrade(id, bytes, token) {
  return transaction('settings', 'readwrite', tx => {
    // Keep the first backup for a particular import even if startup is retried.
    const store = tx.objectStore('settings');
    const key = 'trade-backup:' + id;
    const request = store.get(key);
    request.onsuccess = () => {
      if (request.result?.token !== token) store.put({bytes,token},key);
    };
  });
}

export function clearTradeProgress(id, token) {
  return transaction('settings', 'readwrite', tx => {
    const store = tx.objectStore('settings');
    const key = tradeKey(id);
    const request = store.get(key);
    request.onsuccess = () => {
      if (request.result?.token === token) store.delete(key);
    };
  });
}
