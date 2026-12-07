import {t} from '../ui/language.js';
export const publicSignaling = 'wss://0.peerjs.com/peerjs';

export function signalingEndpoint(value = publicSignaling) {
  const url = new URL(value);
  if (url.protocol !== 'wss:' || url.username || url.password || url.search || url.hash) {
    throw Error('Use a secure wss:// signaling URL without credentials, query, or fragment.');
  }
  return url.href;
}

const endpointKey = 'retro.watch.signaling';
const relayKey = 'retro.watch.relay';

export function networkOptions() {
  try {
    const endpoint = localStorage.getItem(endpointKey) || publicSignaling;
    const relay = JSON.parse(sessionStorage.getItem(relayKey));
    return {endpoint:signalingEndpoint(endpoint), relay, relayOnly: Boolean(relay && sessionStorage.getItem(relayKey + '.only') === 'true')};
  } catch { return {endpoint:publicSignaling, relay:null}; }
}

export function inviteFragment(hostId, key, endpoint) {
  const route = signalingEndpoint(endpoint);
  return hostId + '.' + key + (route === publicSignaling ? '' : '.' + encodeURIComponent(route));
}

export function readInvitation(fragment) {
  const [host, key, ...route] = fragment.slice(1).split('.');
  return {host, key, endpoint: signalingEndpoint(route.length ? decodeURIComponent(route.join('.')) : undefined)};
}

export function mountNetworkSettings(container, {signaling = false} = {}) {
  const form = document.createElement('form');
  const fields = [
    ...(signaling ? [['endpoint', 'Signaling server', 'url', publicSignaling]] : []),
    ['relay', 'TURN relay', 'text', 'turns:relay.example.com:443?transport=tcp'],
    ['username', 'TURN username', 'text', ''],
    ['credential', 'TURN password', 'password', '']
  ];
  const {endpoint, relay, relayOnly} = networkOptions();
  const values = {endpoint: endpoint === publicSignaling ? '' : endpoint,
    relay:relay?.urls, username:relay?.username, credential:relay?.credential};
  for (const [name, text, type, placeholder] of fields) {
    const label = document.createElement('label');
    label.textContent = t(text);
    const field = document.createElement('input');
    Object.assign(field, {name,type,placeholder,value:values[name] ?? '',autocomplete:'off'});
    label.append(field);
    form.append(label);
  }
  const relayMode = document.createElement('label');
  relayMode.textContent = t('Use only my TURN relay');
  const requireRelay = document.createElement('input');
  requireRelay.type = 'checkbox';
  requireRelay.checked = Boolean(relayOnly);
  relayMode.append(requireRelay);
  form.append(relayMode);
  const button = document.createElement('button');
  button.textContent = t('Save connection settings');
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  form.append(button,status);
  form.onsubmit = event => {
    event.preventDefault();
    const data = new FormData(form);
    try {
      const endpoint = signaling ? signalingEndpoint(data.get('endpoint').trim() || undefined) : null;
      const urls = data.get('relay').trim();
      const username = data.get('username');
      const credential = data.get('credential');
      if (urls && (!/^turns?:[a-zA-Z0-9.\-:[\]]+(?:\?transport=(?:tcp|udp))?$/.test(urls) || !username || !credential)) {
        throw Error('Enter a TURN URL, username, and password supplied by your relay provider.');
      }
      if (requireRelay.checked && !urls) throw Error('Enter a TURN relay to use relay-only connections.');
      sessionStorage.setItem(relayKey + '.only', String(requireRelay.checked));
      if (endpoint) localStorage.setItem(endpointKey,endpoint);
      if (urls) sessionStorage.setItem(relayKey, JSON.stringify({urls,username,credential}));
      else sessionStorage.removeItem(relayKey);
      status.textContent = t('Saved. Start a new connection to apply.');
    } catch (error) { status.textContent = t(error.message); }
  };
  container.append(form);
}
