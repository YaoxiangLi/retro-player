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
    const session = { frame, romURL, started: false };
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
      // Moving focus out of the game checkpoints SRAM. The local runtime holds
      // this Web Lock until IndexedDB finishes the write.
      const prior = document.activeElement;
      frame.contentWindow.focus();
      if (prior && prior !== frame && prior !== document.body) prior.focus({preventScroll:true});
      else window.focus();
      frame.blur();
      const lockName = 'retro-player:checkpoint:' + playerURL.pathname;
      this.closing = (async () => {
        if (navigator.locks) await navigator.locks.request(lockName, () => {});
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
