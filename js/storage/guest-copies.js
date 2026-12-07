import {digest,validateCheckpoint} from './trade-saves.js';
import {transaction} from './database.js';

async function recoveryStore(mode, operation) {
  const db=await new Promise((resolve,reject)=>{
    const open=indexedDB.open('retro-link-recovery',1);
    open.onupgradeneeded=()=>open.result.createObjectStore('saves');
    open.onsuccess=()=>resolve(open.result);
    open.onerror=()=>reject(open.error);
  });
  try {
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('saves',mode);
      let result;
      tx.oncomplete=()=>resolve(result);
      tx.onabort=()=>reject(tx.error || Error('Guest recovery transaction interrupted.'));
      operation(tx.objectStore('saves'),value=>{ result=value; });
    });
  } finally { db.close(); }
}

export function storeLinkSave(key,record) {
  return recoveryStore('readwrite',store=>store.put(record,key));
}

function guestKey(key) {
  return Array.isArray(key) && key.length===4 && typeof key[0]==='string' &&
    /^gba-[a-f0-9]{64}$/.test(key[1]) && key[2]==='guest' && ['checkpoint','final'].includes(key[3]);
}

export function listGuestCopies() {
  return recoveryStore('readonly',(store,finish)=>{
    const copies=[];
    const request=store.openCursor();
    request.onsuccess=()=>{
      const cursor=request.result;
      if (!cursor) return finish(copies);
      if (guestKey(cursor.key)) {
        const {token,title,createdAt}=cursor.value;
        copies.push({key:cursor.key,token,title,createdAt});
      }
      cursor.continue();
    };
  });
}

export function cleanGuestCopies(session,id) {
  return recoveryStore('readwrite',store=>{
    for (const kind of ['checkpoint','final']) store.delete([session,id,'guest',kind]);
  });
}

export function deleteGuestCopy({key,token}) {
  if (!guestKey(key)) throw Error('Invalid recovery selection.');
  return recoveryStore('readwrite',(store,finish)=>{
    const read=store.get(key);
    read.onsuccess=()=>{
      if (read.result && read.result.token!==token) return finish(false);
      store.delete(key);
      finish(true);
    };
  });
}

async function checkCopy(record,rom) {
  if (!rom || typeof record.token!=='string' || typeof record.sessionId!=='string' || record.player!=='guest' || !['checkpoint','final'].includes(record.kind) ||
      record.id!=='gba-'+await digest(await rom.arrayBuffer())) throw Error('Choose the matching GBA ROM.');
  await validateCheckpoint(record.id,record);
}

export async function exportGuestCopy({key,token},rom) {
  if (!guestKey(key)) throw Error('Invalid recovery selection.');
  const record=await recoveryStore('readonly',(store,finish)=>{
    const read=store.get(key);
    read.onsuccess=()=>finish(read.result);
  });
  if (!record || record.token!==token || record.id!==key[1] || record.sessionId!==key[0] || record.kind!==key[3])
    throw Error('Recovery copy changed. Reopen recovery and try again.');
  return encodeGuestCopy(record,rom);
}

export async function encodeGuestCopy(record,rom) {
  await checkCopy(record,rom);
  let binary='';
  for (const byte of record.bytes) binary+=String.fromCharCode(byte);
  return new Blob([JSON.stringify({...record,bytes:btoa(binary)})],{type:'application/json'});
}

export async function decodeGuestCopy(file,rom) {
  if (!file || file.size>256*1024) throw Error('Invalid recovery file size.');
  const record=JSON.parse(await file.text());
  if (typeof record?.bytes!=='string') throw Error('Invalid recovery file.');
  record.bytes=Uint8Array.from(atob(record.bytes),c=>c.charCodeAt(0));
  await checkCopy(record,rom);
  return record;
}

// Host and guest independently assign tokens to the same verified battery snapshot.
export function sameGuestProgress(existing,record) {
  return existing?.player==='guest' && existing.id===record.id &&
    existing.sessionId===record.sessionId && existing.checksum===record.checksum;
}

export async function importGuestCopy(file,rom) {
  const record=await decodeGuestCopy(file,rom);
  // Queue only in an empty slot. The existing solo restore backs up and verifies native SRAM.
  return transaction('settings','readwrite',(tx,finish,fail)=>{
    const store=tx.objectStore('settings');
    const key='trade-save:'+record.id;
    const pending=store.get(key);
    pending.onsuccess=()=>{
      if (pending.result) {
        if (sameGuestProgress(pending.result,record)) return finish(false);
        return fail(Error('Restore the existing pending checkpoint first.'));
      }
      const receipt=store.get('trade-imported:'+record.id);
      receipt.onsuccess=()=>{
        if (sameGuestProgress(receipt.result,record)) return finish(false);
        store.put(record,key);
        finish(true);
      };
    };
  });
}
