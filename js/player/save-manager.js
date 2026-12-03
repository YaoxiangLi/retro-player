// EmulatorJS uses a numeric game ID; its native save filename retains the full hash.
export function saveConfiguration(id, core, stateLocation) {
  return {
    EJS_gameName: id + '.' + core,
    EJS_gameID: parseInt(id.split('-').pop().slice(0, 13), 16),
    EJS_defaultOptions: {
      ...(core === 'nds' ? {
        melonds_touch_mode: matchMedia('(pointer: coarse)').matches ? 'Touch' : 'Mouse',
        lockMouse: 'disabled'
      } : {}),
      'save-state-location': stateLocation,
      'save-save-interval': '30'
    }
  };
}
