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

export function openConnection(id, secret, {onReady, onMessage, onFailure, endpoint}) {
  if (!validId(id) || !/^[0-9a-f]{64}$/.test(secret)) throw Error('This invitation is incomplete.');
  const key = crypto.subtle.importKey('raw', bytes(secret), 'AES-GCM', false, ['encrypt', 'decrypt']);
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
  function params(source, destination, type, iv) {
    return {name: 'AES-GCM', iv, additionalData: encoder.encode([source, destination, type].join('|'))};
  }
  socket.onerror = () => fail('The signaling server is unreachable. Try a server both players can reach.');
  socket.onclose = () => fail('The invitation service disconnected.');
  socket.onmessage = async event => {
    if (closed || typeof event.data !== 'string' || event.data.length > 100000) return;
    let envelope;
    try { envelope = JSON.parse(event.data); } catch { return; }
    const {src, type} = envelope;
    const payload = envelope.payload?.metadata;
    if (type === 'OPEN') {
      clearTimeout(startup);
      if (heartbeat) return;
      heartbeat = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({type:'HEARTBEAT'}));
      }, 5000);
      onReady();
      return;
    }
    if (['ERROR','ID-TAKEN','INVALID-KEY'].includes(type)) return fail('The invitation service could not open this room.');
    if (!validId(src) || !['ANSWER','OFFER'].includes(type)) return;
    if (!payload || !/^[0-9a-f]{24}$/.test(payload.iv) || typeof payload.body !== 'string') return;
    let message;
    try {
      const encrypted = Uint8Array.from(atob(payload.body), c => c.charCodeAt(0));
      const decrypted = await crypto.subtle.decrypt(params(src, id, type, bytes(payload.iv)), await key, encrypted);
      message = JSON.parse(new TextDecoder().decode(decrypted));
    } catch { return; }
    if (!closed) Promise.resolve(onMessage(src, message)).catch(() => fail('The private connection failed.'));
  };
  async function send(dst, type, message) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt(params(id, dst, type, iv), await key, encoder.encode(JSON.stringify(message)));
    if (closed || socket.readyState !== WebSocket.OPEN) throw Error('The invitation service disconnected.');
    const body = btoa(String.fromCharCode(...new Uint8Array(encrypted)));
    socket.send(JSON.stringify({type, dst, payload: {type:'media', connectionId:'mc-' + [id,dst].sort().join('-'),
      sdp:{type:type.toLowerCase(),sdp:'v=0\r\n'}, metadata:{iv:hex(iv),body}}}));
  }
  return {send, close};
}

export function makePeer(onEnd) {
  const {relay,relayOnly} = networkOptions();
  const peer = new RTCPeerConnection({iceServers:relay ? [relay] : iceServers, iceTransportPolicy:relayOnly ? 'relay' : 'all'});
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
