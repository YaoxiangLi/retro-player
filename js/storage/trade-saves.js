import {read, transaction} from './database.js';

const tradeKey = id => 'trade-save:' + id;
const gbaId = /^gba-[a-f0-9]{64}$/;
const saveSizes = new Set([512,8192,32768,65536,131072]);

export function validGbaSave(bytes) {
  return ArrayBuffer.isView(bytes) && Object.prototype.toString.call(bytes) === '[object Uint8Array]' && saveSizes.has(bytes.length);
}

export async function readGbaSave(id, exactPath) {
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
      const names = exactPath ? [exactPath] : ['mGBA/',''].flatMap(folder=>
        ['.srm','.sav','.gba.srm','.gba.sav'].map(ext=>path+'/'+folder+id+ext));
      // Select the most recently written matching slot, or the core's exact path during import.
      let latest, outstanding=names.length;
      for (const key of names) {
        const request=store.get(key);
        request.onerror=()=>reject(request.error);
        request.onsuccess=()=>{
          const file=request.result;
          if (ArrayBuffer.isView(file?.contents) && file.contents.BYTES_PER_ELEMENT === 1 && saveSizes.has(file.contents.byteLength) && (!latest || file.timestamp>latest.timestamp)) latest=file;
          if (!--outstanding) resolve(latest ? new Uint8Array(latest.contents) : null);
        };
      }
    });
  } finally { db.close(); }
}

export function tradeProgress(id) {
  return read('settings', 'get', tradeKey(id));
}

export function tradeBackup(id) {
  return read('settings', 'get', 'trade-backup:' + id);
}

export async function digest(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
    b=>b.toString(16).padStart(2,'0')).join('');
}

export async function checkpointRecord(id, bytes, {player,sessionId,kind}, token = crypto.randomUUID()) {
  if (!gbaId.test(id) || !validGbaSave(bytes)) throw Error('Invalid cartridge or battery save.');
  if (!['host','guest','legacy'].includes(player) || !sessionId) throw Error('Missing trade identity.');
  const copy = new Uint8Array(bytes);
  return {id, romHash:id.slice(4), version:1, createdAt:Date.now(), player, sessionId, kind,
    token, bytes:copy, checksum:await digest(copy)};
}

export async function validateCheckpoint(id, record) {
  if (!gbaId.test(id) || record.id !== id || record.romHash !== id.slice(4) ||
      record.version !== 1 || !record.token || !record.sessionId || !Number.isFinite(record.createdAt) ||
      !['host','guest','legacy'].includes(record.player) || !validGbaSave(record.bytes) ||
      record.checksum !== await digest(record.bytes)) throw Error('Trade checkpoint identity or checksum is invalid.');
}

export async function pendingCheckpoint(id) {
  const pending = await tradeProgress(id);
  if (!pending) return null;
  // Old records carried only bytes and a token. Their IndexedDB key binds them to the cartridge.
  if (Object.keys(pending).length === 2 && pending.token && validGbaSave(pending.bytes)) {
    return checkpointRecord(id,pending.bytes,{player:'legacy',sessionId:'legacy-'+pending.token,kind:'checkpoint'},pending.token);
  }
  await validateCheckpoint(id,pending);
  return pending;
}

async function write(operation) {
  try {
    return await transaction('settings','readwrite',(tx,finish,fail)=>{
      const after = (request,fn) => {
        request.onsuccess = ()=>{
          try { fn(request.result); } catch (error) { fail(error); }
        };
      };
      operation(tx.objectStore('settings'),after);
    });
  }
  catch (error) {
    if (error.name === 'QuotaExceededError') throw Error('Device storage is full. Free space without clearing this site, then retry.');
    throw error;
  }
}

export async function storeTradeProgress(id, bytes, metadata) {
  const progress = await checkpointRecord(id,bytes,metadata);
  await write(store=>store.put(progress,tradeKey(id)));
  return progress;
}

export async function preserveOriginal(id,bytes,metadata) {
  const record = await checkpointRecord(id,bytes,{...metadata,kind:'original'});
  const key = 'trade-original:'+id+':'+metadata.sessionId;
  await write((store,after)=>{
    after(store.getKey(key),existing=>{ if (existing === undefined) store.put(record,key); });
  });
}

export async function backupBeforeTrade(id, bytes, checkpoint) {
  const key = 'trade-backup:'+id;
  const record = bytes ? await checkpointRecord(id,bytes,{...checkpoint,kind:'before-import'},checkpoint.token) : null;
  await write((store,after)=>{
    after(store.get(key),previous=>{
      if (previous?.token === checkpoint.token) return;
      store.put(record || {...checkpoint,kind:'before-import',bytes:null,checksum:null,absent:true},key);
    });
  });
}

function confirmImport(id, checkpoint) {
  return write((store,after)=>{
    after(store.get(tradeKey(id)),current=>{
      if (current?.token !== checkpoint.token) throw Error('Checkpoint changed during restore. Retry with the latest save.');
      store.put({...checkpoint,kind:'imported',importedAt:Date.now()},'trade-imported:'+id);
      store.delete(tradeKey(id));
    });
  });
}

export async function restoreCheckpoint(manager,id,checkpoint) {
  await validateCheckpoint(id,checkpoint);
  const current = await tradeProgress(id);
  if (!current || current.token !== checkpoint.token) {
    const imported = await read('settings','get','trade-imported:'+id);
    if (!current && imported?.token === checkpoint.token) return;
    throw Error('A newer trade checkpoint is available. Retry with the current one.');
  }
  const path = manager.getSaveFilePath();
  if (!['/data/saves/','/data/saves/mGBA/'].some(folder=>['.srm','.sav','.gba.srm','.gba.sav'].some(ext=>path===folder+id+ext))) throw Error('Wrong cartridge save slot.');
  const original = manager.getSaveFile(false)?.slice();
  if (original?.length && original.length !== checkpoint.bytes.length) throw Error('Battery save size mismatch.');
  await backupBeforeTrade(id,original,checkpoint);
  const backup=await tradeBackup(id);
  if (!backup || backup.token !== checkpoint.token) throw Error('The pre-import backup was not committed.');
  if (!backup.absent && backup.version) await validateCheckpoint(id,backup);
  if (!backup.absent && !validGbaSave(backup.bytes)) throw Error('Invalid pre-import backup.');
  try {
    manager.FS.writeFile(path,checkpoint.bytes);
    manager.loadSaveFiles();
    manager.restart();
    // Native SRAM -> mounted file -> IDBFS. The callback follows syncfs.
    await new Promise((ok,fail)=>manager.saveSaveFiles(error=>error ? fail(error) : ok()));
    const core = manager.getSaveFile(false);
    const disk = await readGbaSave(id,path);
    if (!core || !disk || await digest(core) !== checkpoint.checksum || await digest(disk) !== checkpoint.checksum)
      throw Error('The emulator did not restore the verified checkpoint.');
    await confirmImport(id,checkpoint);
  } catch (error) {
    try {
      if (!backup.absent) manager.FS.writeFile(path,backup.bytes);
      else if (manager.FS.analyzePath(path).exists) manager.FS.unlink(path);
      manager.loadSaveFiles();
      manager.restart();
      await new Promise((ok,fail)=>manager.FS.syncfs(false,e=>e ? fail(e) : ok()));
    } catch (rollback) {
      throw Error('Restore and rollback failed. Local recovery copies are retained. '+rollback.message);
    }
    throw error;
  }
}

// Preserve the failed checkpoint before offering the session's original save to the player.
export async function recoverOriginal(id) {
  const pending = await tradeProgress(id);
  if (!pending) throw Error('No pending trade recovery.');
  let original = pending.sessionId && await read('settings','get','trade-original:'+id+':'+pending.sessionId);
  if (!original) {
    original = await tradeBackup(id);
    if (original?.token !== pending.token) throw Error('No matching pre-import backup is available.');
    if (!original.version && validGbaSave(original.bytes)) original = await checkpointRecord(id,original.bytes,
      {player:'legacy',sessionId:'legacy-'+pending.token,kind:'original'});
  }
  await validateCheckpoint(id,original);
  const replacement=await checkpointRecord(id,original.bytes,{...original,kind:'recovery'});
  await write((store,after)=>{
    after(store.get(tradeKey(id)),current=>{
      if (current?.token !== pending.token) return;
      store.put(pending,'trade-interrupted:'+id+':'+pending.token);
      store.put(replacement,tradeKey(id));
    });
  });
}
