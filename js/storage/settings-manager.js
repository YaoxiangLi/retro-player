import {dsLayouts, defaultDsDisplay} from '../player/ds-display.js';
import {transaction, read} from './database.js';

export const speedKeys = {'KeyF':'F','KeyG':'G','KeyH':'H','Backquote':'`','Period':'.','':'Off'};

export function isSpeedShortcut(event, code) {
  return Boolean(code && event.code === code && !event.repeat && !event.ctrlKey &&
    !event.metaKey && !event.altKey && !event.shiftKey &&
    !event.target.closest?.('input, select, textarea, [contenteditable]'));
}

const defaults = { stateLocation: 'browser', scale: 'fit', volume: 0.8, pixelated: true, fullscreen: false, cheats: false, speedKey: 'KeyF', resetKey: 'Shift+KeyR', speedRatio: 2, ndsDisplay:defaultDsDisplay };
export async function getSettings() {
  return { ...defaults, ...(await read('settings', 'get', 'global')) };
}

export function setSettings(update) {
  const patch = {};
  if (['browser', 'download'].includes(update.stateLocation)) patch.stateLocation = update.stateLocation;
  if (['fit', '2', '3'].includes(update.scale)) patch.scale = update.scale;
  if (Number.isFinite(update.volume)) patch.volume = Math.min(1, Math.max(0, update.volume));
  const display = update.ndsDisplay;
  if (display && Object.hasOwn(dsLayouts,display.layout) &&
      Number.isInteger(display.scale) && display.scale >= 50 && display.scale <= 100 &&
      [display.x,display.y].every(value => Number.isInteger(value) && value >= 0 && value <= 100)) {
    patch.ndsDisplay = {layout:display.layout, scale:display.scale, x:display.x, y:display.y};
  }
  if ([2, 3, 4].includes(update.speedRatio)) patch.speedRatio = update.speedRatio;
  if (['Shift+KeyR', 'KeyR', ''].includes(update.resetKey)) patch.resetKey = update.resetKey;
  if (Object.hasOwn(speedKeys, update.speedKey)) patch.speedKey = update.speedKey;
  for (const key of ['pixelated', 'fullscreen', 'cheats']) {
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
