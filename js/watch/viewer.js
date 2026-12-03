import {mountNetworkSettings, readInvitation} from './network.js';
import {validId, randomId, openConnection, makePeer, gather} from './connection.js';

let invitation;
try { invitation = readInvitation(location.hash); } catch { invitation = {}; }
const {host:hostId, key, endpoint} = invitation;
mountNetworkSettings(document.getElementById('viewerNetwork'));
const guestId = randomId(), video = document.getElementById('game');
const join = document.getElementById('join'), sound = document.getElementById('sound');
const status = message => { document.getElementById('status').textContent = message; };
let transport, signal, timeout, closed = false;
function stop(reason) {
  closed = true;
  clearTimeout(timeout);
  signal?.close();
  transport?.close();
  video.srcObject = null;
  video.hidden = sound.hidden = join.hidden = true;
  status(reason);
}
window.addEventListener('pagehide', () => stop('Viewing ended.'));
if (!validId(hostId) || !/^[0-9a-f]{64}$/.test(key || '')) stop('Open the private invitation sent by your friend.');
else status('Your friend will be asked to approve your request.');
join.onclick = () => {
  join.hidden = true;
  const code = guestId.slice(-6);
  status('Connecting to your friend…');
  timeout = setTimeout(() => stop('The invitation expired or your friend is offline.'), 90000);
  try {
    transport = makePeer(stop);
    const {peer} = transport;
    peer.addTransceiver('video', {direction:'recvonly'});
    peer.addTransceiver('audio', {direction:'recvonly'});
    const stream = new MediaStream();
    video.srcObject = stream;
    peer.ontrack = ({track}) => stream.addTrack(track);
    peer.addEventListener('connectionstatechange', () => {
      if (peer.connectionState !== 'connected' || closed) return;
      clearTimeout(timeout);
      signal.close();
      video.hidden = sound.hidden = false;
      status('Watching live.');
      playWithSound();
    });
    signal = openConnection(guestId, key, {onFailure:stop, endpoint, async onReady() {
      try {
        const sdp = await gather(peer, await peer.createOffer());
        if (closed) return;
        await signal.send(hostId, 'OFFER', {action:'join', sdp});
        status('Waiting for approval. Your viewer code is ' + code + '.');
      } catch (error) { stop(error.message); }
    }, async onMessage(src, payload) {
      if (closed || src !== hostId) return;
      if (payload?.action === 'denied') return stop('The host declined the request or the room is full.');
      if (payload?.action !== 'watch' || payload.sdp?.type !== 'answer') return;
      await peer.setRemoteDescription(payload.sdp);
      clearTimeout(timeout);
      timeout = setTimeout(() => stop('The network connection failed. Check the TURN relay in Connection settings.'), 30000);
      status('Starting the live game…');
    }});
  } catch (error) { stop(error.message); }
};
function updateSoundButton() {
  sound.textContent = video.muted ? 'Enable sound' : 'Mute sound';
}
async function playWithSound() {
  video.muted = false;
  try {
    await video.play();
    if (!closed) status('Watching live.');
  } catch {
    if (closed) return;
    video.muted = true;
    try {
      await video.play();
      if (!closed) status('Watching live. Tap Enable sound to hear the game.');
    } catch {
      if (!closed) status('Press play in the video controls.');
    }
  }
  updateSoundButton();
}
video.addEventListener('volumechange', updateSoundButton);
sound.onclick = () => {
  if (video.muted) playWithSound();
  else {
    video.muted = true;
    status('Watching live. Sound muted.');
  }
};
