import test from 'node:test';
import assert from 'node:assert/strict';
import {guestInput,remoteInput,bindInterruptions} from '../js/link/guest-input.mjs';

for (const event of ['blur','visibilitychange','freeze']) test('immediate release on '+event,()=>{
  const view=new EventTarget(),page=new EventTarget(),sent=[];
  const input=guestInput(mask=>{sent.push(mask);return true;});
  bindInterruptions(view,page,()=>input.interrupt(),()=>input.resume());
  input.sample(16,0);
  page.hidden=true;
  (event==='blur'?view:page).dispatchEvent(new Event(event));
  assert.deepEqual(sent,[16,0]);
  input.sample(16,10);
  assert.deepEqual(sent,[16,0]);
});
test('foreground gamepad waits for neutral',()=>{
  const input=guestInput(()=>true);
  input.interrupt();input.resume();
  assert.equal(input.pad(16),0);
  assert.equal(input.pad(0),0);
  assert.equal(input.pad(16),16);
});
test('repeated interruption is safe and failed release can retry',()=>{
  let success=true;const sent=[];
  const input=guestInput(mask=>{sent.push(mask);return success;});
  input.sample(16,0);success=false;input.interrupt();success=true;input.interrupt();input.interrupt();
  assert.deepEqual(sent,[16,0,0]);
});
test('held input renews its lease; idle input sends no heartbeat',()=>{
  const sent=[];const input=guestInput(mask=>{sent.push(mask);return true;});
  for(const time of [0,10,250]) input.sample(16,time);
  input.sample(0,251);input.sample(0,501);
  assert.deepEqual(sent,[16,16,0]);
});

test('host releases expired input even when no final packet arrives',()=>{
  const remote=remoteInput();
  remote.receive(16,100);
  assert.equal(remote.current(1599),16);
  assert.equal(remote.current(1600),0);
  remote.receive(32,2000);
  remote.receive(0,2001);
  assert.equal(remote.current(2001),0);
});
