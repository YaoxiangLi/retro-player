import {initializeLanguage,language,t} from './ui/language.js';
import {mountGuestRecovery} from "./ui/guest-recovery.js";
import {addDsDisplaySettings} from './ui/ds-display-settings.js';
import {mountNetworkSettings} from './watch/network.js';
import {openWatchHost} from './watch/host.js';
import {identifyButtons} from './player/controller-profile.js';
import {systemIcon} from './ui/system-icon.js';
import {speedKeys, isSpeedShortcut} from './storage/settings-manager.js';
import {sizePlayer} from './core/display-manager.js';
import {systems, requiredBIOS, importROM, listGames, getROM, markPlayed, removeGame, importBIOS, listBIOS, getSettings, setSettings} from './data.js';
import {EmulatorManager} from './player/emulator.js';
import {pendingCheckpoint, tradeProgress, recoverOriginal, digest} from './storage/trade-saves.js';

import {playerReady} from './offline.js';

initializeLanguage();
await playerReady;
const refreshRecovery = mountGuestRecovery();
const $ = id => document.getElementById(id);
const node = (tag, text, className) => {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = tag==='h3' ? text : t(text);
  if (className) element.className = className;
  return element;
};
const byId = id => systems.find(system => system.id === id);
let stopWatch, activeSpeedKey, dsDisplay;
let games = [], current, version = 0, timer;
let activeTrade;
const tradeFragment = () => location.hash.match(/^#(?:t\/|trade=)(.+)$/)?.[1];
let invitation = tradeFragment();
function notify(message) {
  const notice = $('notice');
  const container = document.body.classList.contains('expanded') ? $('emulator') : document.body;
  if (notice.parentElement !== container) container.append(notice);
  notice.textContent = t(message);
  notice.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => notice.hidden = true, 6500);
}
const report = error => notify(error.message || String(error));
const emulator = new EmulatorManager($('screen'), (state, message) => {
  $('state').textContent = t(message || state);
  $('state').dataset.running = String(state === 'running');
}, notify);
let ownership, releasing=Promise.resolve();
async function ownGame(game,ticket) {
  if (!navigator.locks || ownership?.id===game.id) return;
  await releasing;
  if (version!==ticket) throw Error('Game closed.');
  let acquired,failed;
  const ready=new Promise((resolve,reject)=>{ acquired=resolve; failed=reject; });
  const held=navigator.locks.request('retro-player:game:'+game.id,{ifAvailable:true},lock=>{
    if (!lock || version!==ticket) { failed(Error('Close this game in the other tab, then retry.')); return; }
    return new Promise(release=>{ ownership={id:game.id,release,done:held}; acquired(); });
  }).catch(failed);
  await ready;
}
function stop() {
  version++;
  const writes=activeTrade?.dispose();
  activeTrade = null;
  $('emulator').classList.remove('trading','linked');
  $('tradePanel').hidden = true;
  $('tradeRecovery').hidden = true;
  $('retryRecovery').onclick = null;
  $('useOriginal').onclick = null;
  stopWatch?.();
  stopWatch = null;
  $('watchHost').hidden = true;
  $('tradeGame').hidden = true;
  $('dsScreens').hidden = true;
  $('dsScreenDialog').close();
  $('pairDialog').close();
  closeMenu();
  leaveExpanded();
  $('speed').disabled = true;
  showSpeed(1);
  const closing=emulator.stop();
  if (ownership) {
    const held=ownership;
    ownership=null;
    releasing=Promise.allSettled([closing,writes,held.recovery]).then(()=>{held.release(); return held.done;});
  }
  current = null;
  $('exit').hidden = true;
  $('gameTitle').textContent = t('Emulator');
  $('state').textContent = t('Select a game from your library to play.');
}
function navigate() {
  const sections = [...document.querySelectorAll('main > section')];
  const active = sections.find(el => el.id === location.hash.slice(1)) || $('library');
  if (current && active.id !== 'emulator') stop();
  if (active.id === 'settings') refreshRecovery();
  document.body.classList.toggle('playing', active.id === 'emulator' && Boolean(current));
  sections.forEach(el => el.hidden = el !== active);
  document.querySelectorAll('nav a').forEach(a => {
    if (a.hash === '#' + active.id) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}
async function play(game) {
  if (byId(game.system)?.status !== 'available') { notify('Support for this system is planned.'); return; }
  let ticket=version;
  let acquired=false;
  try {
    stop();
    ticket = version;
    current = game;
    $('notice').hidden = true;
    try { sessionStorage.setItem('retro.active-game',game.id); } catch {}
    location.hash = 'emulator';
    navigate();
    $('gameTitle').textContent = game.title;
    $('state').textContent = t('Opening local cartridge…');
    $('exit').hidden = false;
    await ownGame(game,ticket);
    if (ticket !== version) return;
    acquired=true;
    const [blob, settings, tradeSave] = await Promise.all([
      getROM(game.id), getSettings(), game.system === 'gba' ? pendingCheckpoint(game.id) : null
    ]);
    if (ticket !== version) return;
    if (!blob) throw Error('This cartridge is missing. Import the ROM again.');
    await launchSolo(game,blob,settings,tradeSave,ticket);
  } catch (error) {
    if (ticket === version) {
      $('state').textContent = t(error.message);
      notify(error.message);
      if (acquired && game.system==='gba' && await tradeProgress(game.id).catch(report) && ticket===version) {
        $('tradeRecovery').hidden=false;
        $('retryRecovery').onclick=()=>play(game);
        $('useOriginal').onclick=async function() {
          if (ticket!==version || this.disabled) return;
          this.disabled=true;
          try {
            const recovery=recoverOriginal(game.id);
            // Navigation must keep the game lock until the replacement commits.
            if (ownership) ownership.recovery=recovery;
            await recovery;
            if (ticket===version) play(game);
          } catch (failure) { if (ticket===version) report(failure); }
          finally { this.disabled=false; }
        };
      }
    }
  }
}
async function launchSolo(game,blob,settings,tradeSave,ticket) {
  const system = byId(game.system);
  activeSpeedKey = settings.speedKey;
  dsDisplay = settings.ndsDisplay;
  $('speed').title = activeSpeedKey ? t('Fast-forward ({key})',{key:speedKeys[activeSpeedKey]}) : t('Fast-forward');
  sizePlayer($('screen'),system,settings.scale);
  if (tradeSave && await digest(await blob.arrayBuffer()) !== game.id.slice(4)) throw Error('The stored ROM does not match this checkpoint. Reimport the matching cartridge.');
  if (ticket !== version) return;
  await emulator.launch(game, blob, system, settings, tradeSave);
  if (ticket !== version) return;
  if (tradeSave) {
    history.replaceState(null, '', location.pathname + location.hash);
  }
  $('speed').disabled = false;
  $('dsScreens').hidden = system.id !== 'nds';
  $('watchHost').hidden = !window.RTCPeerConnection;
  $('tradeGame').hidden = system.id !== 'gba';
  markPlayed(game.id).then(refresh).catch(report);
}
function renderCards(container, items) {
  container.replaceChildren();
  container.className = 'grid';
  if (!items.length && games.length) {
    const empty = node('div', undefined, 'empty');
    empty.append(node('strong', 'No matching games'),
      node('p', 'Try another title or system.'));
    container.append(empty);
  }
  for (const game of items) {
    const card = node('article', undefined, 'card');
    const played = game.lastPlayed ? new Date(game.lastPlayed).toLocaleDateString(language) : t('Never played');
    const system = byId(game.system);
    const size = game.size < 1048576 ? Math.ceil(game.size / 1024) + ' KiB' : (game.size / 1048576).toFixed(2) + ' MiB';
    card.append(systemIcon(system), node('small', system.name.toUpperCase()), node('h3', game.title),
      node('p', size + ' · ' + played));
    const supported = system.status === 'available';
    const launch = node('button', supported ? '▶ Play' : 'Planned', 'primary');
    launch.disabled = !supported;
    launch.onclick = () => play(game);
    const actions = node('div', undefined, 'card-actions');
    const remove = node('button', 'Remove');
    remove.onclick = async () => {
      if (!confirm(t('Remove “{game}” from the library? Your saves stay on this device.',{game:game.title}))) return;
      try { await removeGame(game.id); await refresh(); } catch (error) { report(error); }
    };
    actions.append(launch, remove);
    card.append(actions);
    container.append(card);
  }
}
function clearFilters() {
  $('search').value = '';
  $('systemFilter').value = '';
}

function renderLibrary() {
  $('welcome').hidden = games.length > 0;
  $('addGame').hidden = games.length === 0;
  const hideFilters = games.length < 2;
  document.querySelector('.filters').hidden = hideFilters;
  if (hideFilters) clearFilters();
  const items = games.filter(g => g.title.toLowerCase().includes($('search').value.toLowerCase()) &&
    (!$('systemFilter').value || g.system === $('systemFilter').value));
  const recentFirst = (a,b) => Number(new Date(b.lastPlayed || 0)) - Number(new Date(a.lastPlayed || 0));
  items.sort($('sort').value === 'name' ? (a,b) => a.title.localeCompare(b.title) : recentFirst);
  renderCards($('games'), items);
  const latest = games.filter(game => game.lastPlayed).sort(recentFirst)[0];
  $('resume').hidden = !latest;
  if (latest) {
    $('resume').textContent = t('Resume {game}',{game:latest.title});
    $('resume').onclick = () => play(latest);
  }
}
async function refresh() {
  games = await listGames();
  renderLibrary();
}
for (const system of systems) $('systemFilter').add(new Option(system.name, system.id));
async function ingest(files) {
  const started = version;
  let imported = false;
  for (const file of files) {
    try {
      await importROM(file);
      imported = true;
      notify(t('Imported {game}',{game:file.name}));
    } catch (error) { report(error); }
  }
  if (imported) clearFilters();
  await refresh();
  if (started !== version) return;
  if (invitation) await openInvitation();
  else location.hash = 'library';
}
for (const button of document.querySelectorAll('.import')) button.onclick = () => $('romFiles').click();
$('romFiles').onchange = async event => {
  const picker = event.currentTarget;
  try { await ingest([...picker.files]); }
  catch (error) { report(error); }
  finally { picker.value = ''; }
};
document.ondragover = event => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); document.body.classList.add('drag'); } };
document.ondragleave = event => { if (!event.relatedTarget) document.body.classList.remove('drag'); };
document.ondrop = event => {
  event.preventDefault();
  document.body.classList.remove('drag');
  if (!event.dataTransfer.files.length) return;
  if (current) {
    notify('Return to the library before importing games.');
    return;
  }
  ingest([...event.dataTransfer.files]).catch(report);
};
$('exit').onclick = () => { stop(); location.hash = 'library'; };
for (const id of ['search','systemFilter','sort']) $(id).oninput = renderLibrary;
async function biosStatus() {
  const filenames = await listBIOS();
  const missing = requiredBIOS.filter(f => !filenames.includes(f));
  $('biosStatus').textContent = (missing.length ? t('Optional for direct boot · Missing {files}',{files:missing.join(', ')}) : t('DS firmware imported')) +
    (filenames.length ? ' · ' + t('Stored {files}',{files:filenames.join(', ')}) : '');
}
$('biosPick').onclick = () => $('biosFiles').click();
$('biosFiles').onchange = async event => {
  for (const file of event.target.files) { try { await importBIOS(file); } catch(error) { report(error); } }
  event.target.value = '';
  await biosStatus().catch(report);
};
function pads() {
  try {
    const names = [...(navigator.getGamepads?.() || [])].filter(Boolean).map(p => p.id);
    $('pads').textContent = names.length ? names.join(', ') : t('Press a controller button to detect a connected gamepad.');
  } catch { $('pads').textContent = t('Gamepad detection is unavailable in this browser.'); }
}
window.addEventListener('gamepadconnected', pads);
window.addEventListener('gamepaddisconnected', pads);
window.addEventListener('hashchange', () => {
  if (tradeFragment()) {
    invitation = tradeFragment();
    openInvitation().catch(report);
  } else navigate();
});
navigate(); pads(); renderLibrary();
async function initialize() {
  const settings = await getSettings();
  dsDefaults.set(settings.ndsDisplay);
  $('stateLocation').value = settings.stateLocation;
  $('stateLocation').onchange = () => setSettings({stateLocation: $('stateLocation').value}).catch(report);
  $('scale').value = settings.scale;
  $('scale').onchange = () => setSettings({scale: $('scale').value}).catch(report);
  $('volume').value = Math.round(settings.volume * 100);
  for (const [code, label] of Object.entries(speedKeys)) $('speedKey').add(new Option(t(label),code));
  $('speedRatio').value = String(settings.speedRatio);
  $('speedRatio').onchange = () => setSettings({speedRatio: Number($('speedRatio').value)}).catch(report);
  $('resetKey').value = settings.resetKey;
  $('resetKey').onchange = () => setSettings({resetKey: $('resetKey').value}).catch(report);
  $('speedKey').value = settings.speedKey;
  $('speedKey').onchange = () => setSettings({speedKey: $('speedKey').value}).catch(report);
  for (const key of ['pixelated','fullscreen','cheats']) $(key).checked = settings[key];
  for (const key of ['volume','pixelated','fullscreen','cheats']) $(key).onchange = () => {
    settings[key] = key === 'volume' ? Number($(key).value)/100 : $(key).checked;
    setSettings({[key]: settings[key]}).catch(report);
  };
  await Promise.all([refresh(), biosStatus()]);
  const id = new URLSearchParams(location.search).get('tradeSave');
  const game = games.find(item => item.id === id);
  if (invitation) await openInvitation();
  else if (game) play(game);
  else if (location.hash === '#emulator') {
    let id;
    try { id = sessionStorage.getItem('retro.active-game'); } catch {}
    const recent = games.filter(item=>item.lastPlayed).sort((a,b)=>new Date(b.lastPlayed)-new Date(a.lastPlayed))[0];
    const active = games.find(item=>item.id === id) || recent;
    if (active) play(active);
    else location.hash = 'library';
  }
}
const dsDialog = $('dsScreenDialog');
const dsDefaults = addDsDisplaySettings($('dsDefaults'), saveDsDisplay);
const dsForm = addDsDisplaySettings(dsDialog, saveDsDisplay, () => dsDialog.close());
function saveDsDisplay(display) {
  dsDisplay = display;
  dsDefaults.set(display);
  emulator.session?.frame.contentWindow.setDsDisplay?.(display);
  setSettings({ndsDisplay:display}).catch(report);
}
$('dsScreens').onclick = () => {
  closeMenu();
  dsForm.set(dsDisplay);
  dsDialog.showModal();
};

const viewport = window.visualViewport;
const gameView = $('emulator');
function fitVisibleViewport() {
  const viewport = window.visualViewport;
  if (!viewport) return;
  for (const [key,value] of Object.entries({
    width:viewport.width, height:viewport.height, top:viewport.offsetTop, left:viewport.offsetLeft
  })) gameView.style.setProperty('--visible-' + key, Math.floor(value) + 'px');
}
for (const name of ['resize','scroll']) viewport?.addEventListener(name,fitVisibleViewport);
window.addEventListener('resize',fitVisibleViewport);
fitVisibleViewport();
initialize().catch(report);
mountNetworkSettings($('networkSettings'),{signaling:true});

function showSpeed(ratio) {
  $('speed').textContent = ratio + '×';
  $('speed').setAttribute('aria-pressed', String(ratio > 1));
}
function toggleSpeed() {
  const runtime = emulator.session?.frame.contentWindow.retroControls;
  if (runtime) showSpeed(runtime.toggleSpeed());
}
$('speed').onclick = toggleSpeed;
window.addEventListener('retro-speed', event => showSpeed(event.detail));
window.addEventListener('keydown', event => {
  if (current && emulator.session?.started && !$('emulator').hidden && $('playActions').hidden) {
    emulator.session.frame.contentWindow.retroControls?.resetShortcut(event);
  }
  if (current && !document.querySelector('dialog[open]') && isSpeedShortcut(event, activeSpeedKey)) {
    event.preventDefault();
    toggleSpeed();
  }
  if (event.key === 'Escape' && !document.querySelector('dialog[open]')) {
    if (!$('playActions').hidden) {
      closeMenu();
      $('playMenu').focus();
    } else if (document.body.classList.contains('expanded')) leaveExpanded();
  }
});
function closeMenu() {
  $('playActions').hidden = true;
  $('playMenu').setAttribute('aria-expanded', 'false');
}
document.addEventListener('pointerdown', event => {
  if (!$('playActions').hidden && !event.target.closest('#playMenu, #playActions')) closeMenu();
});
$('playMenu').onclick = () => {
  $('playActions').hidden = !$('playActions').hidden;
  $('playActions').scrollTop = 0;
  $('playMenu').setAttribute('aria-expanded', String(!$('playActions').hidden));
};
function leaveExpanded() {
  document.body.classList.remove('expanded');
  const notice = $('notice');
  if (notice.parentElement === $('emulator')) document.body.append(notice);
  $('expand').textContent = t('Fullscreen');
  if (document.fullscreenElement === $('emulator')) document.exitFullscreen().catch(report);
}
$('expand').onclick = async () => {
  closeMenu();
  if (document.body.classList.contains('expanded')) { leaveExpanded(); return; }
  document.body.classList.add('expanded');
  $('expand').textContent = t('Leave fullscreen');
  try { await $('emulator').requestFullscreen?.(); } catch { /* The edge-to-edge layout is active. */ }
};
window.addEventListener('retro-exit-expanded', leaveExpanded);
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) leaveExpanded();
});
for (const id of ['controls','bindSpeed']) $(id).onclick = () => {
  if (!emulator.session?.started) return;
  closeMenu();
  const dialog = $('pairDialog');
  dialog.querySelector('h2').textContent = t(id === 'bindSpeed' ? 'Set fast-forward button' : 'Identify buttons');
  identifyButtons(dialog, current.system,
    () => emulator.session?.frame.contentWindow.retroControls?.refreshPad(), id === 'bindSpeed');
};

$('watchHost').onclick = () => {
  closeMenu();
  try { stopWatch = openWatchHost(emulator.session?.frame, notify); } catch (error) { report(error); }
};
async function openInvitation() {
  const hash = invitation.split('~')[1];
  if (!/^(?:[0-9a-f]{8}|[0-9a-f]{64})$/.test(hash || '')) {
    notify('This invitation is incomplete. Ask your friend to share the link again.');
    return;
  }
  const matches = games.filter(item => item.system === 'gba' && item.hash.startsWith(hash));
  const game = matches.length === 1 ? matches[0] : matches.find(item=>item.id === current?.id);
  if (!game) { notify(matches.length ? 'Open the invited game, then open the link again.' : 'Import the same GBA game as your friend to join.'); return; }
  const token = invitation.split('~')[0];
  invitation = null;
  if (current && current.id !== game.id) { stop(); await emulator.closing; }
  await startTrade(game, token);
}
async function startTrade(game, token) {
  if (activeTrade || $('tradeGame').disabled || !game) return;
  const ticket = version;
  let entered=false;
  $('tradeGame').disabled = true;
  closeMenu();
  try {
    await ownGame(game,ticket);
    if (ticket !== version) return;
    const {openTrade} = await import('./link/trade.js');
    if (ticket !== version) return;
    stopWatch?.();
    stopWatch = null;
    current = game;
    $('notice').hidden = true;
    try { sessionStorage.setItem('retro.active-game',game.id); } catch {}
    location.hash = 'emulator';
    navigate();
    $('gameTitle').textContent = game.title;
    $('emulator').classList.add('trading');
    $('tradePanel').hidden = false;
    let session;
    session = activeTrade = openTrade(game, token, async () => {
      entered=true;
      await emulator.stop(true);
      if (ticket !== version || activeTrade !== session) throw Error('Game closed.');
      $('emulator').classList.add('linked');
    }, message => {
      if (current !== game || ticket !== version) return;
      activeTrade = null;
      $('emulator').classList.remove('trading','linked');
      $('tradePanel').hidden = true;
      if (!emulator.session?.started) {
        if (entered || !token) play(game);
        else { stop(); location.hash='library'; }
      }
      if (message) notify(message);
    }, async (blob,checkpoint)=>{
      const settings=await getSettings();
      if (ticket!==version || activeTrade!==session) throw Error('Trade closed before restore.');
      $('emulator').classList.remove('linked');
      $('exit').hidden=false;
      await launchSolo(game,blob,settings,checkpoint,ticket);
      if (ticket!==version || !emulator.session?.started) throw Error('Solo restore was interrupted.');
    });
  } catch (error) {
    if (ticket === version) { play(game); report(error); }
  } finally { $('tradeGame').disabled = false; }
}
$('tradeGame').onclick = () => startTrade(current);

window.addEventListener('retro-save-imported', async event => {
  const game = current;
  const session = emulator.session;
  if (!game || !session?.started || event.detail !== session.frame.contentWindow) return;
  await play(game);
  if (current === game && emulator.session?.started) notify('Save imported. Continue in the game.');
});
for (const [id,action] of [['exportSave','exportFile'],['importSave','chooseFile']]) {
  $(id).onclick = () => {
    closeMenu();
    const files = emulator.session?.frame.contentWindow.retroSaveFiles;
    if (files) files[action]();
    else notify('Start the game first.');
  };
}
