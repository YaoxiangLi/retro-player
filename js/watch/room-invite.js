import {networkOptions, publicSignaling, readInvitation, signalingEndpoint} from './network.js';

const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('');
async function derive(token, purpose, endpoint) {
  if (!/^[A-Za-z0-9_-]{22}$/.test(token)) throw Error('Incomplete private link.');
  const digest = async label => hex(new Uint8Array(await crypto.subtle.digest('SHA-256',
    new TextEncoder().encode('retro-player/v1/' + purpose + '/' + label + '/' + token))));
  const [host, key] = await Promise.all([digest('host'), digest('key')]);
  return {token, host:'retro-' + host.slice(0,32), key, endpoint};
}

export async function createRoomInvitation(purpose) {
  const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))
    .replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
  return derive(token, purpose, networkOptions().endpoint);
}

export function formatRoomInvitation({token, endpoint}) {
  return token + (endpoint && endpoint !== publicSignaling ? '.' + encodeURIComponent(endpoint) : '');
}

export async function decodeRoomInvitation(fragment, purpose) {
  if (fragment.startsWith('#retro-')) return readInvitation(fragment);
  const [token,...route] = fragment.slice(1).split('.');
  return derive(token, purpose, signalingEndpoint(route.length ? decodeURIComponent(route.join('.')) : undefined));
}
