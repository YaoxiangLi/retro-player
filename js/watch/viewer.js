import {initializeLanguage,t} from '../ui/language.js';
import {mountNetworkSettings} from './network.js';
import {validId, randomId, openConnection, makePeer, gather, chatExchange} from './connection.js';
import {showCode} from './chat-code.js';
import {createConversation} from './conversation.js';

import {decodeRoomInvitation} from './room-invite.js';
let invitation;
try { invitation = await decodeRoomInvitation(location.hash,'watch'); } catch { invitation = {}; }
const {host:hostId, key, endpoint} = invitation;
const throughChat = new URLSearchParams(location.search).has('chat');
const networkPanel = document.getElementById('viewerNetwork');
mountNetworkSettings(networkPanel);
const guestId = randomId(), video = document.getElementById('game');
const join = document.getElementById('join'), sound = document.getElementById('sound');
const codes = document.getElementById('chatCodes');
initializeLanguage();
const status = message => { document.getElementById('status').textContent = t(message); };
let transport, signal, timeout, resend, conversation, closed = false;
function stop(reason, retry = true) {
  if (closed) return;
  closed = true;
  clearTimeout(timeout);
  clearInterval(resend);
  signal?.close();
  conversation?.close();
  transport?.close();
  video.srcObject = null;
  video.hidden = sound.hidden = codes.hidden = true;
  join.hidden = !retry;
  join.textContent = t('Try again');
  join.onclick = () => location.reload();
  status(reason);
  if (retry && !throughChat && !networkPanel.open) retryTimer = setTimeout(() => location.reload(), 5000);
}
let retryTimer;
// Let the viewer finish editing the relay before explicitly retrying.
networkPanel.addEventListener('toggle', () => {
  if (networkPanel.open) clearTimeout(retryTimer);
});
window.addEventListener('pagehide', () => { stop('Viewing ended.', false); clearTimeout(retryTimer); });
if (!validId(hostId) || !/^[0-9a-f]{64}$/.test(key || '')) stop('Open the private invitation sent by your friend.', false);
else if (throughChat) {
  join.hidden = false;
  join.textContent = t('Create request code');
  status('Create a request code to send to your friend.');
} else status('Opening the live stream…');
if (!closed) join.onclick = () => {
  join.hidden = true;
  status('Connecting to your friend…');
  timeout = setTimeout(() => stop('Waiting for the host. Check that sharing is on.'), throughChat ? 300000 : 20000);
  try {
    transport = makePeer(stop);
    const {peer} = transport;
    peer.addTransceiver('video', {direction:'recvonly'});
    peer.addTransceiver('audio', {direction:'recvonly'});
    const voice = peer.addTransceiver('audio', {direction:'sendrecv'});
    const chat = peer.createDataChannel('retro-watch-chat');
    conversation = createConversation(document.getElementById('conversation'));
    let connected = false, answering = false;
    const stream = new MediaStream();
    video.srcObject = stream;
    peer.ontrack = ({track, transceiver}) => {
      if (transceiver === voice) conversation.receiveVoice(track);
      else stream.addTrack(track);
    };
    peer.addEventListener('connectionstatechange', () => {
      if (peer.connectionState !== 'connected' || closed || connected) return;
      connected = true;
      clearTimeout(timeout);
      signal?.close();
      codes.hidden = true;
      video.hidden = sound.hidden = false;
      status('Watching live.');
      playWithSound();
    });
    // Gather routes while the invitation service opens.
    const offer = peer.createOffer().then(sdp => gather(peer, sdp));
    offer.catch(error => stop(error.message));
    async function receive(src, payload) {
      if (closed || src !== hostId) return;
      if (payload?.action === 'denied') return stop('Another viewer is connected. Trying again shortly.');
      if (payload?.action !== 'watch' || payload.sdp?.type !== 'answer') return;
      if (answering) return;
      answering = true;
      clearInterval(resend);
      await peer.setRemoteDescription(payload.sdp);
      if (payload.conversation && !closed) {
        conversation.connect(chat);
        conversation.enableVoice(voice);
      } else chat.close();
      if (closed || connected) return;
      codes.hidden = true;
      clearTimeout(timeout);
      timeout = setTimeout(() => stop('The network connection failed. Check the TURN relay in Connection settings.'), 30000);
      status('Starting the live game…');
    }
    if (throughChat) {
      const exchange = chatExchange(guestId, key);
      createRequest(exchange).catch(error => stop(error.message));
      return;
    }
    async function createRequest(exchange) {
      const sdp = await offer;
      if (closed) return;
      const code = await exchange.encode(hostId, 'OFFER', {action:'join', sdp, conversation:true});
      if (closed) return;
      codes.hidden = false;
      status(t('Send your request code to your friend. Viewer code {code}.',{code:guestId.slice(-6)}));
      showCode(document.getElementById('requestCode'), document.getElementById('copyRequest'), code, status);
      const form = document.getElementById('replyForm');
      form.onsubmit = async event => {
        event.preventDefault();
        const submit = form.querySelector('button');
        submit.disabled = true;
        try {
          const reply = await exchange.decode('ANSWER', document.getElementById('replyCode').value);
          if (reply.src !== hostId || reply.payload?.action !== 'watch' || reply.payload.sdp?.type !== 'answer') {
            throw Error('Ask your friend to send the reply code for this request.');
          }
          await receive(reply.src, reply.payload);
        } catch (error) { if (!closed && !connected) status(error.message); }
        finally { submit.disabled = false; }
      };
    }
    signal = openConnection(guestId, key, {onFailure:reason => {
      stop(t(reason) + ' ' + t('Ask your friend to choose Connect through chat for a backup invite.'));
    }, endpoint, async onReady() {
      try {
        const sdp = await offer;
        if (closed) return;
        status('Connecting to the live stream…');
        const sendOffer = () => signal.send(hostId, 'OFFER', {action:'join', sdp, conversation:true});
        resend = setInterval(() => sendOffer().catch(error => stop(error.message)), 3500);
        await sendOffer();
      } catch (error) { stop(error.message); }
    }, onMessage:receive});
  } catch (error) { stop(error.message); }
};
if (!closed && !throughChat) join.click();
function updateSoundButton() {
  sound.textContent = t(video.muted ? 'Enable sound' : 'Mute sound');
}
async function playWithSound() {
  video.muted = false;
  updateSoundButton();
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
