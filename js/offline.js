import {t} from './ui/language.js';
const status = document.getElementById('offlineStatus');
function show(message) {
  if (status) status.textContent = t(message);
}

async function check(worker) {
  if (!worker) return;
  const channel = new MessageChannel();
  channel.port1.onmessage = ({data}) => {
    channel.port1.close();
    show(data.ready ? 'Ready offline' : 'Reconnect to finish offline setup');
  };
  worker.postMessage('offline-status', [channel.port2]);
}

async function register() {
  if (!('serviceWorker' in navigator)) {
    show('Offline play unavailable in this browser');
    return;
  }
  if (!navigator.serviceWorker.controller) show('Preparing offline play…');
  const registration = await navigator.serviceWorker.register(new URL('../sw.js', import.meta.url), {
    updateViaCache: 'none'
  });
  function trackInstall() {
    const worker = registration.installing;
    if (!worker) return;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'redundant' && !registration.active) show('Reconnect to finish offline setup');
    });
  }
  registration.addEventListener('updatefound', trackInstall);
  trackInstall();
  navigator.serviceWorker.ready.then(active => check(active.active)).catch(()=>{});
  return registration;
}

navigator.serviceWorker?.addEventListener('controllerchange', () => check(navigator.serviceWorker.controller));
window.addEventListener('online', () => register().catch(() => show('Offline setup interrupted')));
async function boot() {
  const controller = navigator.serviceWorker?.controller;
  const refresh = performance.getEntriesByType('navigation')[0]?.type === 'reload';
  const setup = register().catch(() => { show('Offline setup unavailable'); });
  if (refresh && controller && navigator.onLine) {
    const registration = await setup;
    if (registration) {
      try {
        if (!registration.waiting && !registration.installing) await registration.update();
        const worker = registration.waiting || registration.installing;
        if (worker) {
          show('Preparing the updated player…');
          await new Promise(resolve => {
            const changed = () => {
              if (worker.state === 'installed') worker.postMessage('activate-release');
              if (worker.state === 'redundant' || navigator.serviceWorker.controller !== controller) done();
            };
            const done = () => {
              clearTimeout(deadline);
              worker.removeEventListener('statechange',changed);
              navigator.serviceWorker.removeEventListener('controllerchange',changed);
              resolve();
            };
            // A failed or stalled download leaves the cached release playable.
            const deadline = setTimeout(done,60000);
            navigator.serviceWorker.addEventListener('controllerchange',changed);
            worker.addEventListener('statechange',changed);
            changed();
          });
        }
        if (navigator.serviceWorker.controller !== controller) { location.reload(); await new Promise(()=>{}); }
      } catch { /* Play using the verified release already on this device. */ }
    }
  }
}
export const playerReady = boot();

// Ask in response to a user gesture when the player first starts building a local library.
document.addEventListener('click', function persist(event) {
  if (!event.target.closest('.import')) return;
  document.removeEventListener('click', persist);
  navigator.storage?.persist?.().catch(() => {});
});
