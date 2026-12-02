import {transaction, read} from './database.js';

const defaults = { stateLocation: 'browser', scale: 'fit', volume: 0.8, pixelated: true, fullscreen: false };
export async function getSettings() {
  return { ...defaults, ...(await read('settings', 'get', 'global')) };
}

export function setSettings(update) {
  const patch = {};
  if (['browser', 'download'].includes(update.stateLocation)) patch.stateLocation = update.stateLocation;
  if (['fit', '2', '3'].includes(update.scale)) patch.scale = update.scale;
  if (Number.isFinite(update.volume)) patch.volume = Math.min(1, Math.max(0, update.volume));
  for (const key of ['pixelated', 'fullscreen']) {
    if (typeof update[key] === 'boolean') patch[key] = update[key];
  }
  return transaction('settings', 'readwrite', (tx, finish) => {
    const store = tx.objectStore('settings');
    const request = store.get('global');
    request.onsuccess = () => {
      const settings = { ...defaults, ...request.result, ...patch };
      store.put(settings, 'global');
      finish(settings);
    };
  });
}
