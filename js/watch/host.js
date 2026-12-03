import {networkOptions, inviteFragment} from './network.js';
import {randomId, inviteKey, openConnection, makePeer, gather} from './connection.js';

const hosts = new WeakMap();

function capture(game) {
  const audio = game.Module?.AL?.currentCtx;
  const mixer = audio?.gain ? [audio.gain] : Object.values(audio?.sources ?? {}).map(source => source.gain).filter(Boolean);
  if (!audio?.audioCtx || !mixer.length || !game.canvas?.captureStream) {
    throw Error('Game audio and video capture are unavailable in this browser.');
  }
  const stream = game.canvas.captureStream(30);
  const destination = audio.audioCtx.createMediaStreamDestination();
  for (const source of mixer) source.connect(destination);
  stream.addTrack(destination.stream.getAudioTracks()[0]);
  return {stream, close() {
    for (const source of mixer) source.disconnect(destination);
    stream.getTracks().forEach(track => track.stop());
  }};
}

// Called by the in-game menu. Calling again reopens the existing sharing panel.
export function openWatchHost(frame) {
  if (hosts.has(frame)) {
    const host = hosts.get(frame);
    host.show();
    return host.stop;
  }
  const game = frame?.contentWindow?.EJS_emulator;
  if (!game?.started) throw Error('Start your game before inviting a viewer.');
  const dialog = document.createElement('dialog');
  dialog.className = 'watch-panel';
  dialog.setAttribute('aria-label', 'Share gameplay');
  dialog.innerHTML = `<h2>Watch with a friend</h2><p class="watch-status" role="status"></p>
    <input class="watch-url" aria-label="Private invitation link" type="url" readonly hidden>
    <button class="watch-copy" hidden>Copy invite</button><button class="watch-allow" hidden>Allow viewer</button>
    <button class="watch-deny" hidden>Decline</button><button class="watch-back">Back to game</button>
    <button class="watch-stop">Stop sharing</button>`;
  (document.fullscreenElement || document.body).append(dialog);
  const element = name => dialog.querySelector('.watch-' + name);
  const status = text => { element('status').textContent = text; };
  let link, media, transport, guest, offer, timer, signal, closed = false;
  const hostId = randomId(), secret = inviteKey();
  const {endpoint} = networkOptions();
  function show() {
    if (!dialog.open) dialog.showModal();
  }
  function stop() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    signal?.close();
    transport?.close();
    media?.close();
    window.removeEventListener('pagehide', stop);
    hosts.delete(frame);
    dialog.remove();
  }
  function ended(message) {
    if (closed) return;
    stop();
    // Leave a dismissible status in the sharing panel without interrupting gameplay.
    document.body.append(dialog);
    for (const button of dialog.querySelectorAll('button,input')) button.hidden = true;
    element('back').hidden = false;
    element('back').onclick = () => dialog.remove();
    dialog.addEventListener('close', () => dialog.remove(), {once:true});
    status(message);
    show();
  }
  function arm(ms, message) {
    clearTimeout(timer);
    timer = setTimeout(() => ended(message), ms);
  }
  async function message(src, payload) {
    if (closed || payload?.action !== 'join' || payload.sdp?.type !== 'offer' || typeof payload.sdp.sdp !== 'string') return;
    if (guest) {
      if (src !== guest) await signal.send(src, 'ANSWER', {action:'denied'});
      return;
    }
    guest = src;
    offer = payload.sdp;
    element('copy').hidden = element('url').hidden = true;
    element('allow').hidden = element('deny').hidden = false;
    status('Viewer ' + src.slice(-6) + ' wants to watch your game and hear its audio. Check this code with your friend.');
    show();
    arm(60000, 'Viewer approval timed out.');
  }
  element('allow').onclick = async () => {
    element('allow').hidden = element('deny').hidden = true;
    status('Connecting your viewer…');
    arm(30000, 'The connection timed out. The free relay may be unavailable.');
    try {
      const audioContext = game.Module?.AL?.currentCtx?.audioCtx;
      // Resume in the approval gesture, before WebRTC negotiation yields control.
      const resume = audioContext?.state !== 'running' ? audioContext?.resume().catch(() => {}) : null;
      transport = makePeer(ended);
      const {peer} = transport;
      await peer.setRemoteDescription(offer);
      if (closed) return;
      await resume;
      if (closed) return;
      media = capture(game);
      for (const track of media.stream.getTracks()) {
        const transceiver = peer.getTransceivers().find(t => t.receiver.track.kind === track.kind);
        if (!transceiver) throw Error('Your friend’s browser did not request game audio and video.');
        transceiver.direction = 'sendonly';
        await transceiver.sender.replaceTrack(track);
        transceiver.sender.setStreams(media.stream);
      }
      peer.addEventListener('connectionstatechange', () => {
        if (peer.connectionState !== 'connected' || closed) return;
        // Only this guest can watch. Closing signaling also invalidates the invite.
        signal.close();
        arm(2 * 60 * 60 * 1000, 'The two-hour sharing session ended.');
        status('Your friend is watching. Open this panel to stop sharing.');
        dialog.close();
      });
      const sdp = await gather(peer, await peer.createAnswer());
      if (!closed) await signal.send(guest, 'ANSWER', {action:'watch', sdp});
    } catch (error) { ended(error.message); }
  };
  element('deny').onclick = async () => {
    try { await signal.send(guest, 'ANSWER', {action:'denied'}); } finally { stop(); }
  };
  element('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(link);
      status('Invite copied. It expires in five minutes.');
    } catch {
      element('url').select();
      status('Select and copy the private invite.');
    }
  };
  element('stop').onclick = stop;
  element('back').onclick = () => dialog.close();
  hosts.set(frame, {show, stop});
  window.addEventListener('pagehide', stop);
  status('Creating a private invitation…');
  show();
  try {
    signal = openConnection(hostId, secret, {onMessage:message, onFailure:ended, endpoint, onReady() {
      const url = new URL('../../watch.html', import.meta.url);
      url.hash = inviteFragment(hostId, secret, endpoint);
      link = url.href;
      element('url').value = link;
      element('url').hidden = element('copy').hidden = false;
      status('Send this private link to one friend. It expires in five minutes.');
      arm(5 * 60 * 1000, 'The invitation expired. Open sharing to create another.');
    }});
  } catch (error) { ended(error.message); }
  return stop;
}
