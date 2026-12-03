const status = document.getElementById('offlineStatus');
function show(message) {
  if (status) status.textContent = message;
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
  const active = await navigator.serviceWorker.ready;
  await check(active.active);
}

navigator.serviceWorker?.addEventListener('controllerchange', () => check(navigator.serviceWorker.controller));
window.addEventListener('online', () => register().catch(() => show('Offline setup interrupted')));
register().catch(() => show('Offline setup unavailable'));

// Ask in response to a user gesture when the player first starts building a local library.
document.addEventListener('click', function persist(event) {
  if (!event.target.closest('.import')) return;
  document.removeEventListener('click', persist);
  navigator.storage?.persist?.().catch(() => {});
});
