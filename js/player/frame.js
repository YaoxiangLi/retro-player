import {attachControls} from './controller-profile.js';
import {gbaControls} from './input-manager.js';
import {saveConfiguration} from './save-manager.js';

import {requiredBIOS, getBIOS} from '../storage/bios-manager.js';

window.startRetroPlayer = async ({ id, core, romURL, settings }, onStart, onError, onReady, onPlayback) => {
  const data = new URL('./vendor/emulatorjs/data/', document.baseURI);
  document.documentElement.toggleAttribute('data-pixelated', settings.pixelated);
  const firmware = {};
  if (core === 'nds') {
    for (const name of requiredBIOS) {
      const file = await getBIOS(name);
      if (file) firmware['/' + name] = URL.createObjectURL(file);
    }
  }
  Object.assign(window, {
    EJS_externalFiles: firmware,
    EJS_player: '#game',
    EJS_core: core,
    EJS_gameUrl: romURL,
    ...saveConfiguration(id, core, settings.stateLocation),
    EJS_pathtodata: data.href,
    // The native start gesture selects the touch overlay and unlocks mobile audio.
    EJS_startOnLoaded: !matchMedia('(pointer: coarse)').matches,
    EJS_threads: false,
    EJS_Buttons: {
      exitEmulation: false,
      ...(!window.MediaRecorder ? {screenRecord:false} : {}),
      pause: { callback: () => onPlayback('paused') },
      play: { callback: () => onPlayback('running') }
    },
    ...(core === 'gba' ? { EJS_defaultControls: gbaControls } : {}),
    EJS_fullscreenOnLoaded: Boolean(settings.fullscreen),
    EJS_volume: settings.volume,
    EJS_CacheLimit: 0,
    EJS_ready: onReady,
    EJS_onGameStart: () => {
      attachControls(window.EJS_emulator, core);
      onStart();
    }
  });

  const loader = document.createElement('script');
  loader.src = new URL('loader.js', data).href;
  loader.onerror = () => onError('EmulatorJS is missing. Install the bundled runtime using scripts/vendor-emulator.sh.');
  document.head.append(loader);
};
