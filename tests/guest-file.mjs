import test from 'node:test';
import assert from 'node:assert/strict';
import {checkpointRecord,digest} from '../js/storage/trade-saves.js';
import {encodeGuestCopy,decodeGuestCopy} from '../js/storage/guest-copies.js';

const rom=new Blob(['fixture cartridge']);
const id='gba-'+await digest(await rom.arrayBuffer());
const record=await checkpointRecord(id,new Uint8Array(32768).fill(73),
  {kind:'final',player:'guest',sessionId:'fixture-session'});
const file=await encodeGuestCopy(record,rom);

test('repeated exports are identical and retain verified bytes and identity',async()=>{
  assert.equal(await file.text(),await (await encodeGuestCopy(record,rom)).text());
  assert.deepEqual(await decodeGuestCopy(file,rom),record);
});
test('reject a different cartridge on export and import',async()=>{
  const other=new Blob(['other cartridge']);
  await assert.rejects(encodeGuestCopy(record,other),/matching GBA ROM/);
  await assert.rejects(decodeGuestCopy(file,other),/matching GBA ROM/);
});
test('reject corruption before queuing any restore',async()=>{
  const damaged=JSON.parse(await file.text());
  damaged.bytes='AAAA'+damaged.bytes.slice(4);
  await assert.rejects(decodeGuestCopy(new Blob([JSON.stringify(damaged)]),rom),/checksum/);
});

test('host export matches the guest receipt for the same progress despite independent tokens',async()=>{
  const {sameGuestProgress}=await import('../js/storage/guest-copies.js');
  const receipt={...record,kind:'imported',token:'guest-generated-token'};
  assert.equal(sameGuestProgress(receipt,record),true);
  for (const difference of [{player:'host'},{sessionId:'another-room'},{id:'another-rom'},{checksum:'another-save'}]) {
    assert.equal(sameGuestProgress({...receipt,...difference},record),false);
  }
});
