import {localizeMarkup,t} from '../ui/language.js';
import {publicSignaling} from './network.js';
import {createRoomInvitation, formatRoomInvitation} from './room-invite.js';
import {openConnection, makePeer, gather, chatExchange} from './connection.js';
import {showCode} from './chat-code.js';
import {createConversation} from './conversation.js';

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
export function openWatchHost(frame, notify = () => {}) {
  if (hosts.has(frame)) {
    const host = hosts.get(frame);
    host.show();
    return host.stop;
  }
  const game = frame?.contentWindow?.EJS_emulator;
  if (!game?.started) throw Error('Start your game before inviting a viewer.');
  game.Module?.AL?.currentCtx?.audioCtx?.resume().catch(() => {});
  let session, stopped = false, restartTimer;
  const invitation = createRoomInvitation('watch');
  const owner = {
    show() { session?.show(); },
    stop() {
      stopped = true;
      clearTimeout(restartTimer);
      session?.stop();
      hosts.delete(frame);
      window.removeEventListener('pagehide', owner.stop);
    }
  };
  function start(visible) {
    if (stopped) return;
    session = startSession(game, invitation, visible, notify, owner.stop, message => {
      const reopen = session.dialog.open;
      session.stop();
      if (reopen) notify(message);
      restartTimer = setTimeout(() => start(reopen), 1000);
    });
  }
  hosts.set(frame,owner);
  window.addEventListener('pagehide',owner.stop);
  start(true);
  return owner.stop;
}

function startSession(game, invitation, visible, notify, stopSharing, reconnect) {
  const dialog = document.createElement('dialog');
  dialog.className = 'watch-panel';
  dialog.setAttribute('aria-label', 'Share gameplay');
  dialog.innerHTML = `<h2>Watch with a friend</h2><p class="watch-status" role="status"></p>
    <input class="watch-url" aria-label="Private invitation link" type="url" readonly hidden>
    <button class="watch-copy" hidden>Copy invite</button>
    <button class="watch-back">Back to game</button>
    <button class="watch-stop">Stop sharing</button><button class="watch-chat">Connect through chat</button>
    <form class="watch-request" hidden><textarea aria-label="Viewer request code" placeholder="Paste your friend’s request code" required></textarea>
    <button type="submit">Check request</button></form>
    <textarea class="watch-answer" aria-label="Reply code" readonly hidden></textarea>
    <button class="watch-copy-answer" hidden>Copy reply code</button>`;
  localizeMarkup(dialog);
  (document.fullscreenElement || document.body).append(dialog);
  const element = name => dialog.querySelector('.watch-' + name);
  const status = text => { element('status').textContent = t(text); };
  let link, media, transport, guest, offer, reply, timer, signal, conversation;
  let closed = false, throughChat = false, supportsConversation = false;
  let hostId, secret, room, failures = 0;
  function show() {
    if (!dialog.open) dialog.showModal();
  }
  function release() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    conversation?.close();
    signal?.close();
    transport?.close();
    media?.close();

  }
  function stop() {
    release();
    dialog.remove();
  }
  function ended(message) {
    if (closed) return;
    reconnect(message);
  }
  function arm(ms, message) {
    clearTimeout(timer);
    timer = setTimeout(() => ended(message), ms);
  }
  async function message(src, payload) {
    if (closed || payload?.action !== 'join' || payload.sdp?.type !== 'offer' || typeof payload.sdp.sdp !== 'string') return;
    if (guest) {
      if (src !== guest) await signal.send(src, 'ANSWER', {action:'denied'});
      else if (reply && !throughChat) await signal.send(src,'ANSWER',reply);
      return;
    }
    guest = src;
    offer = payload.sdp;
    supportsConversation = payload.conversation === true;
    element('chat').hidden = element('request').hidden = true;
    await answer();
  }
  async function answer() {
    status('Connecting your viewer…');
    arm(throughChat ? 180000 : 30000, 'The connection timed out. Check that both players are online.');
    try {
      transport = makePeer(ended);
      const {peer} = transport;
      if (supportsConversation) {
        conversation = createConversation(dialog, notify);
        peer.ondatachannel = ({channel}) => {
          channel.addEventListener('close', () => ended('Viewer disconnected. Reopening your room.'));
          conversation.connect(channel);
        };
        peer.ontrack = ({track}) => {
          if (track.kind === 'audio') conversation.receiveVoice(track);
        };
      }
      await peer.setRemoteDescription(offer);
      if (closed) return;
      media = capture(game);
      const transceivers = peer.getTransceivers();
      for (const track of media.stream.getTracks()) {
        const transceiver = transceivers.find(t => t.receiver.track.kind === track.kind);
        if (!transceiver) throw Error('Your friend’s browser did not request game audio and video.');
        transceiver.direction = 'sendonly';
        await transceiver.sender.replaceTrack(track);
        transceiver.sender.setStreams(media.stream);
      }
      const voice = supportsConversation ? transceivers.filter(t => t.receiver.track.kind === 'audio')[1] : null;
      if (voice) voice.direction = 'sendrecv';
      let connected = false;
      peer.addEventListener('connectionstatechange', () => {
        if (peer.connectionState !== 'connected' || closed || connected) return;
        connected = true;
        // Only this guest can watch. Reopen the same room when this session ends.
        signal.close();
        clearTimeout(timer);
        status('Your friend is watching. Open this panel to stop sharing.');
        dialog.close();
      });
      const sdp = await gather(peer, await peer.createAnswer());
      if (closed) return;
      conversation?.enableVoice(voice);
      reply = {action:'watch', sdp, conversation:supportsConversation};
      await signal.send(guest, 'ANSWER', reply);
    } catch (error) { ended(error.message); }
  }
  element('copy').onclick = async () => {
    try {
      if (navigator.share) { await navigator.share({title:t('Watch my game'),url:link}); return; }
      await navigator.clipboard.writeText(link);
      status('Link copied. Anyone with it can watch while sharing is on.');
    } catch (error) {
      if (error.name === 'AbortError') return;
      element('url').select();
      status('Select and copy the private invite.');
    }
  };
  element('stop').onclick = stopSharing;
  element('back').onclick = () => dialog.close();
  function showInvite(route) {
    const url = new URL('../../', import.meta.url);
    url.hash = 'w/' + formatRoomInvitation({...room, endpoint:route});
    if (throughChat) url.searchParams.set('chat', '1');
    link = url.href;
    element('url').value = link;
    element('copy').textContent = t(navigator.share ? 'Share invite' : 'Copy invite');
    element('url').hidden = element('copy').hidden = false;
    status(throughChat ? 'Send this invite to your friend, then paste the request code they send back.'
      : 'Anyone with this link can watch while sharing is on. One viewer at a time.');

  }
  element('chat').onclick = () => {
    clearTimeout(timer);
    throughChat = true;
    signal?.close();
    const exchange = chatExchange(hostId, secret);
    signal = { close() {}, async send(dst, type, payload) {
      if (payload.action !== 'watch') return;
      const code = await exchange.encode(dst, type, payload);
      if (closed) return;
      status('Send this reply code to your friend to start the stream.');
      showCode(element('answer'), element('copy-answer'), code, status);
    }};
    element('chat').hidden = true;
    const request = element('request');
    request.hidden = false;
    request.onsubmit = async event => {
      event.preventDefault();
      try {
        const {src, payload} = await exchange.decode('OFFER', request.querySelector('textarea').value);
        await message(src, payload);
        if (!closed && !guest) status('Ask your friend to copy a new request code.');
      } catch (error) { if (!closed) status(error.message); }
    };
    showInvite(publicSignaling);
  };
  if (visible) show();
  element('chat').hidden = true;
  status('Opening your watch room…');
  function connect(route) {
    function failed(reason) {
      if (closed || throughChat) return;
      if (guest) { ended(reason); return; }
      if (route !== publicSignaling) { connect(publicSignaling); return; }
      status('Reconnecting… You can also connect through chat.');
      timer = setTimeout(() => connect(route), Math.min(15000, 1000 * 2 ** Math.min(4,failures++)));
    }
    try {
      signal = openConnection(hostId, secret, {watch:true, onMessage:message, onFailure:failed, endpoint:route, onReady() {
        if (closed || throughChat) return;
        failures = 0;
        showInvite(route);
      }});
    } catch (error) { failed(error.message); }
  }
  invitation.then(value => {
    if (closed) return;
    room = value;
    ({host:hostId,key:secret} = room);
    element('chat').hidden = false;
    showInvite(room.endpoint);
    connect(room.endpoint);
  }).catch(error => { if (!closed) status(error.message); });
  return {show, stop, dialog};
}
