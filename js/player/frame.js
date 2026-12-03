import {attachDsDisplay} from './ds-display.js';
import {attachTouchControls} from './touch-controls.js';
import {attachControls} from './controller-profile.js';
import {gbaControls} from './input-manager.js';
import {cartridgeFiles} from './save-files.js';
import {saveConfiguration} from './save-manager.js';
import {backupBeforeTrade} from '../storage/trade-saves.js';

import {requiredBIOS, getBIOS} from '../storage/bios-manager.js';

window.startRetroPlayer = async ({ id, title, core, romURL, settings, tradeSave }, onStart, onError, onReady, onPlayback) => {
  const data = new URL('./vendor/emulatorjs/data/', document.baseURI);
  document.getElementById('game').dataset.system = core;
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
      cheat: settings.cheats === true,
      ...(!window.MediaRecorder ? {screenRecord:false} : {}),
      pause: { callback: () => onPlayback('paused') },
      play: { callback: () => onPlayback('running') }
    },
    ...(core === 'gba' ? { EJS_defaultControls: gbaControls } : {}),
    EJS_fullscreenOnLoaded: Boolean(settings.fullscreen),
    EJS_volume: settings.volume,
    EJS_CacheLimit: 0,
    EJS_onSaveSave: ({save}) => window.retroSaveFiles?.exportFile(save),
    EJS_onSaveState: ({state}) => {
      const runtime = window.EJS_emulator;
      if (runtime.getSettingValue('save-state-location') === 'browser' && runtime.saveInBrowserSupported()) {
        runtime.storage.states.put(runtime.getBaseFileName() + '.state',state)
          .then(()=>runtime.displayMessage(runtime.localization('SAVE SAVED TO BROWSER'))).catch(()=>runtime.displayMessage('Could not save state.'));
      } else window.retroSaveFiles?.exportFile(state,'.state');
    },
    EJS_onLoadSave: () => window.retroSaveFiles?.chooseFile(),
    EJS_ready: onReady,
    EJS_onGameStart: async () => {
      const runtime = window.EJS_emulator;
      if (core === 'gba' && tradeSave) {
        const manager = runtime.gameManager;
        let path, original, written = false;
        const sync = () => new Promise((resolve,reject) => manager.FS.syncfs(false, error => error ? reject(error) : resolve()));
        try {
          path = manager.getSaveFilePath();
          if (!path.startsWith('/data/saves/')) throw Error('The game save slot is unavailable.');
          original = manager.getSaveFile(false);
          if (original) await backupBeforeTrade(id, original, tradeSave.token);
          manager.FS.writeFile(path, new Uint8Array(tradeSave.bytes));
          written = true;
          manager.loadSaveFiles();
          manager.restart();
          await sync();
        } catch (error) {
          if (written) {
            try {
              if (original) manager.FS.writeFile(path, original);
              else manager.FS.unlink(path);
              manager.loadSaveFiles();
              await sync();
            } catch { /* The independent backup and trade save remain available. */ }
          }
          onError('Could not apply the trade save. ' + error.message);
          return;
        }
      }
      window.retroSaveFiles = cartridgeFiles(runtime,title,core,message=>runtime.displayMessage(message));
      const updateTouch = attachTouchControls(runtime, core);
      if (core === 'nds') window.setDsDisplay = attachDsDisplay(runtime,settings.ndsDisplay);
      attachControls(runtime, core, settings.speedKey, settings.speedRatio, updateTouch);
      onStart();
    }
  });

  const loader = document.createElement('script');
  loader.src = new URL('loader.js', data).href;
  loader.onerror = () => onError('EmulatorJS is missing. Install the bundled runtime using scripts/vendor-emulator.sh.');
  document.head.append(loader);
};
