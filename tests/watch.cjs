// Use two isolated pages. The caller leaves the host page running a GBA cartridge.
// Local CI routes only signaling through an in-memory PeerServer; WebRTC media
// and the emulator stay real. Set publicService for a live network smoke test.
const assert = require('node:assert/strict');

async function routeSignaling(...pages) {
  const peers = new Map();
  const received = [];
  await Promise.all(pages.map(async page => {
    // CI uses real peer connections on the same machine. Public STUN/TURN
    // availability is covered by the separately run public-service smoke test.
    await page.addInitScript(() => {
      const NativePeer = window.RTCPeerConnection;
      window.RTCPeerConnection = class extends NativePeer {
        constructor(options) { super({...options,iceServers:[]}); }
      };
    });
    await page.routeWebSocket('wss://0.peerjs.com/**', socket => {
      const id = new URL(socket.url()).searchParams.get('id');
      peers.set(id, socket);
      socket.onMessage(packet => {
        const {dst,type,payload} = JSON.parse(packet);
        if (dst) received.push([type,peers.has(dst)]);
        if (dst) peers.get(dst)?.send(JSON.stringify({type,src:id,dst,payload}));
      });
      socket.onClose(() => peers.delete(id));
      socket.send(JSON.stringify({type:'OPEN'}));
    });
  }));
  return received;
}

async function verifyWatch(host, guest, {publicService = false} = {}) {
  const trace = publicService ? [] : await routeSignaling(host,guest);
  await host.locator('#playMenu').click();
  await host.locator('#watchHost').click();
  const invite = host.locator('.watch-url');
  await invite.waitFor({timeout:20000});
  await guest.bringToFront();
  await guest.goto(await invite.inputValue());
  await guest.locator('#join').click();
  try { await host.locator('.watch-allow').waitFor({timeout:30000}); }
  catch (error) { throw Error((await guest.locator('#status').textContent()) + ' Signaling: ' + JSON.stringify(trace), {cause:error}); }
  assert.equal(await guest.locator('#game').isVisible(),false);
  await host.locator('.watch-allow').click();
  await guest.waitForFunction(() => document.querySelector('video').videoWidth > 0,null,{timeout:35000});
  await guest.locator('#sound').click();
  const output = await guest.evaluate(async () => {
    const video = document.querySelector('video');
    const ctx = new AudioContext();
    await ctx.resume();
    const audio = ctx.createMediaStreamSource(video.srcObject);
    const meter = ctx.createAnalyser();
    audio.connect(meter);
    const sample = new Float32Array(meter.fftSize);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const surface = canvas.getContext('2d');
    let sound = false, red = false;
    for (let i = 0; i < 60 && (!sound || !red); i++) {
      surface.drawImage(video, video.videoWidth / 2, video.videoHeight / 2, 1, 1, 0, 0, 1, 1);
      const [r,g,b] = surface.getImageData(0,0,1,1).data;
      red ||= r > 140 && g < 90 && b < 90;
      meter.getFloatTimeDomainData(sample);
      sound ||= sample.some(v => Math.abs(v) > 0.003);
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    await ctx.close();
    return {red,sound};
  });
  assert.deepEqual(output,{red:true,sound:true});
  await host.locator('#playMenu').click();
  await host.locator('#watchHost').click();
  await host.locator('.watch-stop').click();
  console.log('Verified host approval, read-only game video, and non-silent viewer audio.');
}
module.exports = {verifyWatch,routeSignaling};
