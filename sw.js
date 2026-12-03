'use strict';
importScripts('./offline-assets.js');

const scope = self.registration.scope;
const prefix = 'retro-player:' + new URL(scope).pathname + ':release:';
const cacheName = prefix + VERSION;
const inventory = Object.entries(ASSETS);
const paths = new Set(inventory.map(([name]) => new URL(name, scope).pathname));

async function matches(response, hash) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer()));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('') === hash;
}

async function download(cache, name, hash, previous) {
  const url = new URL(name, scope).href;
  if (await cache.match(url)) return; // A previous, interrupted install verified this file.
  if (previous) {
    const existing = await previous.match(url);
    if (existing && await matches(existing,hash)) { await cache.put(url,existing); return; }
  }
  const response = await fetch(url, {cache: 'reload'});
  if (!response.ok || response.redirected) throw Error('Offline asset unavailable: ' + name);
  if (!await matches(response,hash)) throw Error('Offline asset changed during installation: ' + name);
  await cache.put(url, response);
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    const older = (await caches.keys()).filter(key=>key.startsWith(prefix) && key !== cacheName).pop();
    const previous = older && await caches.open(older);
    // Bound downloads and decoded data in memory on mobile devices.
    for (let offset = 0; offset < inventory.length; offset += 4) {
      await Promise.all(inventory.slice(offset, offset + 4).map(([name, hash]) => download(cache, name, hash, previous)));
    }
    // Older players cannot ask a waiting worker to activate on refresh.
    if (previous) {
      const bootstrap = await previous.match(new URL('js/offline.js',scope).href);
      if (bootstrap && !(await bootstrap.text()).includes('activate-release')) await self.skipWaiting();
    }
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await self.clients.claim();
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
    }
  })());
});

self.addEventListener('message', event => {
  if (event.data === 'activate-release') { event.waitUntil(self.skipWaiting()); return; }
  if (event.data !== 'offline-status' || !event.ports.length) return;
  event.waitUntil((async () => {
    const keys = await (await caches.open(cacheName)).keys();
    const present = new Set(keys.map(request => new URL(request.url).pathname));
    event.ports[0].postMessage({ready: [...paths].every(path => present.has(path))});
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' && request.method !== 'HEAD') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const key = url.pathname === new URL(scope).pathname ? new URL('index.html', scope).pathname : url.pathname;
  if (!paths.has(key)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    let response = await cache.match(new URL(key, scope).href);
    if (!response) {
      const name = key.slice(new URL(scope).pathname.length);
      await download(cache, name, ASSETS[name]);
      response = await cache.match(new URL(key, scope).href);
    }
    return request.method === 'HEAD' ? new Response(null, {headers: response.headers, status: response.status}) : response;
  })());
});
