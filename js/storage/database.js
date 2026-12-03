let database;

function openDatabase() {
  if (database) return database;
  database = new Promise((resolve, reject) => {
    const request = indexedDB.open('retro-player', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('games', { keyPath: 'id' });
      db.createObjectStore('roms');
      db.createObjectStore('bios');
      db.createObjectStore('settings');
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); database = undefined; };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  }).catch(error => {
    database = undefined;
    throw new Error('Local browser storage is unavailable. Check site storage permissions.', {cause:error});
  });
  return database;
}

// Each operation queues its reads and writes before returning control to IndexedDB.
export async function transaction(stores, mode, operation) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let result;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error || new Error('Browser storage operation was interrupted.'));
    const finish = value => { result = value; };
    const fail = error => { tx.abort(); reject(error); };
    try { operation(tx, finish, fail); }
    catch (error) { fail(error); }
  });
}

export function read(store, method, ...args) {
  return transaction(store, 'readonly', (tx, finish) => {
    const request = tx.objectStore(store)[method](...args);
    request.onsuccess = () => finish(request.result);
  });
}

