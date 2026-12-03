const assert = require('node:assert/strict');
const {routeSignaling} = require('../watch.cjs');

async function verifyRoom(browser, url) {
  const host = await browser.newPage(), guest = await browser.newPage();
  try {
    await routeSignaling(host, guest);
    await Promise.all([host.goto(url), guest.goto(url)]);
    const invite = await host.evaluate(async () => {
      const {connectRoom,newLinkInvite} = await import('./js/link/room.mjs');
      const invite = newLinkInvite();
      window.room = await connectRoom({
        invite,hosting:true,romHash:'a'.repeat(64),stream:new MediaStream(),
        approve:async()=>true,receiveSave:async(kind,bytes)=>{ window.received=[kind,...bytes]; },
        receiveKeys:mask=>{window.keys=mask;},onPause:reason=>{window.paused=reason;},
        onActive(){},onStatus(){}
      });
      return invite;
    });
    await guest.evaluate(async invite => {
      const {connectRoom,storeLinkSave} = await import('./js/link/room.mjs');
      window.room = await connectRoom({
        invite,hosting:false,romHash:'a'.repeat(64),onStream(){},
        async receiveSave(kind,bytes,digest) {
          await storeLinkSave(digest,bytes);
          window.received=[kind,...bytes];
        },
        onPause(){},onActive(){},onStatus(){}
      });
    },invite);
    await Promise.all([host,guest].map(page=>page.evaluate(()=>window.room.ready)));
    await guest.evaluate(async () => {
      await window.room.sendSave(Uint8Array.of(4,5,6));
      window.room.setKeys(9);
    });
    assert.deepEqual(await host.evaluate(()=>window.received),['original',4,5,6]);
    await host.waitForFunction(()=>window.keys===9);
    await host.evaluate(()=>window.room.sendSave(Uint8Array.of(7,8)));
    assert.deepEqual(await guest.evaluate(()=>window.received),['checkpoint',7,8]);
    await guest.evaluate(()=>window.room.close());
    await host.waitForFunction(()=>window.paused?.includes('last confirmed save'));
    console.log('Verified browser link input, both save transfers, guest storage acknowledgment and disconnect pause.');
  } finally { await Promise.all([host.close(),guest.close()]); }
}
module.exports = {verifyRoom};
