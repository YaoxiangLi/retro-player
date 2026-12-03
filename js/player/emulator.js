const playerURL = new URL('../../player.html', import.meta.url);

export class EmulatorManager {
  constructor(container, onStatus = () => {}, onSaveError = () => {}) {
    this.container = container;
    this.onStatus = onStatus;
    this.onSaveError = onSaveError;
    this.session = null;
    this.closing = Promise.resolve();
  }

  async launch(game, blob, system, settings, tradeSave) {
    this.stop();
    const frame = document.createElement('iframe');
    frame.title = game.title + ' game screen';
    frame.allow = 'autoplay; fullscreen; gamepad; screen-wake-lock';
    frame.allowFullscreen = true;
    frame.style.cssText = 'display:block;border:0;width:100%;';
    frame.style.aspectRatio = String(system.aspectRatio);
    const romURL = URL.createObjectURL(blob);
    const session = { frame, romURL, core: system.core, started: false };
    this.session = session;
    this.onStatus('loading-assets', 'Loading emulator assets…');

    try {
      await this.closing;
      if (this.session !== session) throw new DOMException('Game closed', 'AbortError');
      await new Promise((resolve, reject) => {
        session.cancel = () => reject(new DOMException('Game closed', 'AbortError'));
        const fail = message => reject(new Error(message));
        session.timeout = setTimeout(() => fail('Game startup timed out. Check the local EmulatorJS runtime and system core.'), 120000);
        frame.addEventListener('load', () => {
          const status = (...args) => {
            if (this.session === session) this.onStatus(...args);
          };
          try {
            frame.contentWindow.startRetroPlayer({
              id: game.id, title: game.title, core: system.core, romURL, settings, tradeSave
            }, resolve, fail, () => status('loading-rom', 'Loading cartridge…'),
            state => status(state, state === 'paused' ? 'Paused' : system.name + ' · ' + system.coreName)).catch(reject);
          } catch (error) {
            reject(error);
          }
        }, { once: true });
        frame.src = playerURL.href;
        this.container.append(frame);
      });
      if (this.session !== session) throw new DOMException('Game closed', 'AbortError');
      session.started = true;
      this.onStatus('running', system.name + ' · ' + system.coreName);
    } catch (error) {
      if (this.session === session) {
        this.stop();
        this.onStatus('error', error.message);
      }
      throw error;
    } finally {
      clearTimeout(session.timeout);
    }
  }

  stop(requireSave = false) {
    const session = this.session;
    if (!session) return this.closing;
    this.session = null;
    const { frame, romURL } = session;
    session.cancel?.();
    clearTimeout(session.timeout);
    URL.revokeObjectURL(romURL);
    let saveError;
    if (session.started) {
      frame.style.visibility = 'hidden';
      frame.inert = true;
      const lockName = 'retro-player:checkpoint:' + playerURL.pathname;
      this.closing = (async () => {
        // mGBA buffers cartridge writes for at least 16 emulated frames.
        // Use the host timer because navigation can hide the player document.
        if (session.core === 'gba') await new Promise(resolve => setTimeout(resolve, 750));
        const abort = new AbortController();
        const deadline = setTimeout(() => abort.abort(new Error('The save did not finish in time.')), 10000);
        const save = async () => {
          const manager = frame.contentWindow.EJS_emulator.gameManager;
          await new Promise((resolve, reject) => {
            const cancel = () => reject(abort.signal.reason);
            abort.signal.addEventListener('abort', cancel, {once:true});
            manager.saveSaveFiles(error => {
              abort.signal.removeEventListener('abort', cancel);
              if (error) reject(error);
              else resolve();
            });
          });
        };
        try {
          if (navigator.locks) await navigator.locks.request(lockName, {signal:abort.signal}, save);
          else await save();
        } catch (error) {
          saveError = new Error('Could not finish saving. ' + (error?.message || String(error)));
          this.onSaveError(saveError.message);
        } finally {
          clearTimeout(deadline);
        }
        frame.style.display = 'none';
        await new Promise(resolve => {
          const remove = () => {
            clearTimeout(fallback);
            frame.remove();
            resolve();
          };
          const fallback = setTimeout(remove, 2000);
          frame.addEventListener('load', remove, { once:true });
          frame.src = 'about:blank';
        });
      })();
    } else {
      frame.remove();
    }
    this.onStatus('stopped', 'Game closed');
    return requireSave ? this.closing.then(() => { if (saveError) throw saveError; }) : this.closing;
  }
}
