import {networkOptions, signalingEndpoint} from './network.js';

// The signaling endpoint and public ICE configuration are the PeerJS 1.5.5 defaults.
// The host and guest use the PeerServer routing envelope. The invitation key
// stays in the URL fragment and protects the SDP inside that envelope.
const hex = bytes => Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
export const randomId = () => 'retro-' + hex(crypto.getRandomValues(new Uint8Array(16)));
export const inviteKey = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export const validId = id => typeof id === 'string' && /^retro-[0-9a-f]{32}$/.test(id);
const bytes = string => Uint8Array.from(string.match(/../g), v => parseInt(v, 16));
const encoder = new TextEncoder();
const iceServers = [
  {urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302']},
  {urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp'}
];

function sealingKey(secret) {
  if (!/^[0-9a-f]{64}$/.test(secret)) throw Error('This invitation is incomplete.');
  return crypto.subtle.importKey('raw', bytes(secret), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
const encryptionOptions = (src, dst, type, iv) => ({
  name:'AES-GCM', iv, additionalData:encoder.encode([src, dst, type].join('|'))
});
async function encrypt(key, src, dst, type, message) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt(
    encryptionOptions(src, dst, type, iv), await key, encoder.encode(JSON.stringify(message))));
  let binary = '';
  for (const byte of encrypted) binary += String.fromCharCode(byte);
  return {iv:hex(iv), body:btoa(binary)};
}
async function decrypt(key, src, dst, type, payload) {
  if (!/^[0-9a-f]{24}$/.test(payload?.iv) || typeof payload.body !== 'string') throw Error('Invalid encrypted message.');
  const encrypted = Uint8Array.from(atob(payload.body), c => c.charCodeAt(0));
  const decoded = await crypto.subtle.decrypt(encryptionOptions(src, dst, type, bytes(payload.iv)), await key, encrypted);
  return JSON.parse(new TextDecoder().decode(decoded));
}

export function chatExchange(id, secret) {
  const key = sealingKey(secret);
  return {
    async encode(dst, type, payload) {
      const {iv, body} = await encrypt(key, id, dst, 'chat-' + type, payload);
      return [id, iv, body].join('.');
    },
    async decode(type, code) {
      try {
        if (code.length > 100000) throw Error();
        const parts = code.trim().split('.');
        const [src, iv, body] = parts;
        if (parts.length !== 3 || !validId(src)) throw Error();
        return {src, payload:await decrypt(key, src, id, 'chat-' + type, {iv, body})};
      } catch { throw Error('This code does not match your invite. Ask your friend to copy the full code again.'); }
    }
  };
}

export function openConnection(id, secret, {onReady, onMessage, onFailure, endpoint}) {
  if (!validId(id)) throw Error('This invitation is incomplete.');
  const key = sealingKey(secret);
  const url = new URL(signalingEndpoint(endpoint));
  url.search = new URLSearchParams({key: 'peerjs', id, token: randomId(), version:'1.5.5'});
  const socket = new WebSocket(url);
  let closed = false, heartbeat;
  const startup = setTimeout(() => fail('The signaling server did not respond. Check the room’s server URL.'), 12000);
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(startup);
    clearInterval(heartbeat);
    socket.close();
  }
  function fail(reason) {
    if (closed) return;
    close();
    onFailure(reason);
  }
  socket.onerror = () => fail('The signaling server is unreachable. Try a server both players can reach.');
  socket.onclose = () => fail('The invitation service disconnected.');
  socket.onmessage = async event => {
    if (closed || typeof event.data !== 'string' || event.data.length > 100000) return;
    let envelope;
    try { envelope = JSON.parse(event.data); } catch { return; }
    if (!envelope || typeof envelope !== 'object') return;
    const {src, type} = envelope;
    const payload = envelope.payload?.metadata;
    if (type === 'OPEN') {
      clearTimeout(startup);
      if (heartbeat) return;
      heartbeat = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({type:'HEARTBEAT'}));
      }, 5000);
      Promise.resolve().then(onReady).catch(() => fail('The invitation service could not open this room.'));
      return;
    }
    if (['ERROR','ID-TAKEN','INVALID-KEY'].includes(type)) return fail('The invitation service could not open this room.');
    if (!validId(src) || !['ANSWER','OFFER'].includes(type)) return;
    let message;
    try { message = await decrypt(key, src, id, type, payload); } catch { return; }
    if (!closed) Promise.resolve().then(() => onMessage(src, message)).catch(() => fail('The private connection failed.'));
  };
  async function send(dst, type, message) {
    const metadata = await encrypt(key, id, dst, type, message);
    if (closed || socket.readyState !== WebSocket.OPEN) throw Error('The invitation service disconnected.');
    socket.send(JSON.stringify({type, dst, payload: {type:'media', connectionId:'mc-' + [id,dst].sort().join('-'),
      sdp:{type:type.toLowerCase(),sdp:'v=0\r\n'}, metadata}}));
  }
  return {send, close};
}

export function makePeer(onEnd) {
  const {relay,relayOnly} = networkOptions();
  const routes = relayOnly ? [relay] : relay ? [relay, ...iceServers] : iceServers;
  const peer = new RTCPeerConnection({iceServers:routes, iceTransportPolicy:relayOnly ? 'relay' : 'all'});
  let grace;
  peer.onconnectionstatechange = () => {
    clearTimeout(grace);
    if (peer.connectionState === 'failed') onEnd('Could not reach your friend. Check the TURN relay settings if your network blocks direct connections.');
    if (peer.connectionState === 'disconnected') grace = setTimeout(() => onEnd('Your friend disconnected.'), 10000);
  };
  return {peer, close() {
    clearTimeout(grace);
    peer.onconnectionstatechange = null;
    peer.close();
  }};
}

export async function gather(peer, description) {
  await peer.setLocalDescription(description);
  if (peer.iceGatheringState !== 'complete') {
    await new Promise(resolve => {
      const done = () => {
        clearTimeout(timeout);
        peer.removeEventListener('icegatheringstatechange', changed);
        resolve();
      };
      const changed = () => { if (peer.iceGatheringState === 'complete') done(); };
      const timeout = setTimeout(done, networkOptions().relay ? 12000 : 6500);
      peer.addEventListener('icegatheringstatechange', changed);
      changed();
    });
  }
  if (!peer.localDescription) throw Error('The connection closed.');
  return peer.localDescription.toJSON();
}
