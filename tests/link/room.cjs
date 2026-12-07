const assert = require('node:assert/strict');
const serialCartridge = require('./cartridge.cjs');
const {routeSignalingAt} = require('../watch.cjs');

async function verifyRoom(browser, url) {
  const host = await browser.newPage(), guest = await browser.newPage();
  try {
    const endpoint = 'wss://link-signaling.test/peerjs';
    await routeSignalingAt(endpoint,host,guest);
    await Promise.all([host.goto(url), guest.goto(url)]);
    const invite = await host.evaluate(async endpoint => {
      const {connectRoom,newLinkInvite} = await import('./js/link/room.mjs');
      const invite = {...newLinkInvite(),endpoint};
      window.room = await connectRoom({
        invite,hosting:true,romHash:'a'.repeat(64),stream:new MediaStream(),
        approve:async()=>true,receiveSave:async(kind,bytes)=>{ window.received=[kind,...bytes]; },
        receiveKeys:mask=>{window.keys=mask;},onPause:reason=>{window.paused=reason;},
        onActive(){},onStatus(){}
      });
      return invite;
    },endpoint);
    await guest.evaluate(async invite => {
      const {connectRoom,storeLinkSave} = await import('./js/link/room.mjs');
      window.room = await connectRoom({
        invite,hosting:false,consented:true,romHash:'a'.repeat(64),onStream(){},
        async receiveSave(kind,bytes,digest) {
          await storeLinkSave(digest,bytes);
          window.received=[kind,...bytes];
        },
        onPause(){},onActive(){},onStatus(){}
      });
    },invite);
    await Promise.all([host,guest].map(page=>page.evaluate(()=>window.room.ready)));
    await guest.evaluate(async () => {
      const save = new Uint8Array(32768);
      save[0] = 0x73;
      await window.room.sendSave(save);
      window.room.setKeys(9);
    });
    await host.waitForFunction(()=>window.keys===9);
    const result = await host.evaluate(async rom => {
      const {openGbaLink} = await import('./js/link/gba.mjs');
      const original = new Uint8Array(32768);
      original[0] = 0x42;
      const room = await openGbaLink({rom:Uint8Array.from(rom),saves:[original,Uint8Array.from(window.received.slice(1))]});
      try {
        for (let frame = 0; frame < 100; frame++) room.step();
        await window.room.sendSave(room.checkpoint(1));
        return [...room.checkpoint(0).slice(0,2)];
      } finally { room.close(); }
    }, [...serialCartridge()]);
    assert.deepEqual(result,[0x42,0x73]);
    assert.deepEqual(await guest.evaluate(()=>window.received.slice(0,3)),['checkpoint',0x73,0x42]);
    await guest.evaluate(()=>window.room.close());
    await host.waitForFunction(()=>Boolean(window.paused));
    assert.equal(await host.evaluate(()=>window.keys),0);
    console.log('Verified browser link input, both save transfers, guest storage acknowledgment and disconnect pause.');
  } finally { await Promise.all([host.close(),guest.close()]); }
}
module.exports = {verifyRoom};
