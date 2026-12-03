const playerURL = new URL('../../player.html', import.meta.url);

export class EmulatorManager {
  constructor(container, onStatus = () => {}) {
    this.container = container;
    this.onStatus = onStatus;
    this.session = null;
    this.closing = Promise.resolve();
  }

  async launch(game, blob, system, settings) {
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
          try {
            frame.contentWindow.startRetroPlayer({
              id: game.id, core: system.core, romURL, settings
            }, resolve, fail, () => this.onStatus('loading-rom', 'Loading cartridge…'),
            state => this.onStatus(state, state === 'paused' ? 'Paused' : system.name + ' · ' + system.coreName)).catch(reject);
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

  stop() {
    const session = this.session;
    if (!session) return this.closing;
    this.session = null;
    const { frame, romURL } = session;
    session.cancel?.();
    clearTimeout(session.timeout);
    URL.revokeObjectURL(romURL);
    if (session.started) {
      frame.style.visibility = 'hidden';
      frame.inert = true;
      const lockName = 'retro-player:checkpoint:' + playerURL.pathname;
      this.closing = (async () => {
        // mGBA buffers cartridge writes for at least 16 emulated frames.
        // Use the host timer because navigation can hide the player document.
        if (session.core === 'gba') await new Promise(resolve => setTimeout(resolve, 750));
        const manager = frame.contentWindow.EJS_emulator.gameManager;
        const save = () => new Promise(resolve => manager.saveSaveFiles(resolve));
        try {
          if (navigator.locks) await navigator.locks.request(lockName, save);
          else await save();
        } catch (error) {
          this.onStatus('error', 'Could not finish saving: ' + error.message);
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
    return this.closing;
  }
}
