// EmulatorJS uses a numeric game ID; its native save filename retains the full hash.
export function saveConfiguration(id, core, stateLocation) {
  const EJS_gameName = id + '.' + core;
  const EJS_gameID = parseInt(id.split('-').pop().slice(0, 13), 16);
  // EmulatorJS loads a saved game's entire settings object instead of merging
  // defaults. Fill only missing GBA preferences before it initializes the core.
  if (core === 'gba') {
    const key = 'ejs-' + EJS_gameID + '-gba-' + EJS_gameName + '-settings';
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (saved?.settings && !Object.hasOwn(saved.settings, 'rewindEnabled')) {
        saved.settings.rewindEnabled = 'enabled';
        const buttons = saved.controlSettings?.[0];
        if (buttons && !buttons[28] && !Object.values(buttons).some(button => button?.value === 66)) {
          buttons[28] = {value:66};
        }
        localStorage.setItem(key, JSON.stringify(saved));
      }
    } catch { /* Keep existing preferences intact when storage is unavailable. */ }
  }
  return {
    EJS_gameName,
    EJS_gameID,
    EJS_defaultOptions: {
      ...(core === 'gba' ? {rewindEnabled:'enabled'} : {}),
      ...(core === 'nds' ? {
        melonds_touch_mode: matchMedia('(pointer: coarse)').matches ? 'Touch' : 'Mouse',
        lockMouse: 'disabled'
      } : {}),
      'save-state-location': stateLocation,
      'save-save-interval': '30'
    }
  };
}
