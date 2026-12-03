import {addDsDisplaySettings} from './ui/ds-display-settings.js';
import {mountNetworkSettings} from './watch/network.js';
import {openWatchHost} from './watch/host.js';
import {identifyButtons} from './player/controller-profile.js';
import {systemIcon} from './ui/system-icon.js';
import {speedKeys, isSpeedShortcut} from './storage/settings-manager.js';
import {sizePlayer} from './core/display-manager.js';
import {systems, requiredBIOS, importROM, listGames, getROM, markPlayed, removeGame, importBIOS, listBIOS, getSettings, setSettings} from './data.js';
import {EmulatorManager} from './player/emulator.js';

const $ = id => document.getElementById(id);
const node = (tag, text, className) => {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
};
const byId = id => systems.find(system => system.id === id);
let stopWatch, activeSpeedKey, dsDisplay;
let games = [], current, version = 0, timer;
function notify(message) {
  $('notice').textContent = message;
  $('notice').hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => $('notice').hidden = true, 6500);
}
const report = error => notify(error.message || String(error));
const emulator = new EmulatorManager($('screen'), (state, message) => {
  $('state').textContent = message || state;
  $('state').dataset.running = String(state === 'running');
});
function stop() {
  version++;
  stopWatch?.();
  stopWatch = null;
  $('watchHost').hidden = true;
  $('dsScreens').hidden = true;
  $('dsScreenDialog').close();
  closeMenu();
  leaveExpanded();
  $('speed').disabled = true;
  showSpeed(1);
  emulator.stop();
  current = null;
  $('exit').hidden = true;
  $('gameTitle').textContent = 'Emulator';
  $('state').textContent = 'Select a game from your library to play.';
}
function navigate() {
  const sections = [...document.querySelectorAll('main > section')];
  const active = sections.find(el => el.id === location.hash.slice(1)) || $('library');
  if (current && active.id !== 'emulator') stop();
  document.body.classList.toggle('playing', active.id === 'emulator' && Boolean(current));
  sections.forEach(el => el.hidden = el !== active);
  document.querySelectorAll('nav a').forEach(a => {
    if (a.hash === '#' + active.id) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}
async function play(game) {
  if (byId(game.system)?.status !== 'available') { notify('Support for this system is planned.'); return; }
  stop();
  const ticket = version;
  current = game;
  location.hash = 'emulator';
  navigate();
  $('gameTitle').textContent = game.title;
  $('state').textContent = 'Opening local cartridge…';
  $('exit').hidden = false;
  try {
    const [blob, settings] = await Promise.all([getROM(game.id), getSettings()]);
    if (ticket !== version) return;
    if (!blob) throw Error('This cartridge is missing. Import the ROM again.');
    const system = byId(game.system);
    activeSpeedKey = settings.speedKey;
    dsDisplay = settings.ndsDisplay;
    $('speed').title = activeSpeedKey ? 'Fast-forward (' + speedKeys[activeSpeedKey] + ')' : 'Fast-forward';
    sizePlayer($('screen'),system,settings.scale);
    await emulator.launch(game, blob, system, settings);
    if (ticket !== version) return;
    $('speed').disabled = false;
    $('dsScreens').hidden = system.id !== 'nds';
    $('watchHost').hidden = !window.RTCPeerConnection;
    await markPlayed(game.id);
    await refresh();
  } catch (error) {
    if (ticket === version) $('state').textContent = error.message;
  }
}
function renderCards(container, items) {
  container.replaceChildren();
  container.className = 'grid';
  if (!items.length) {
    const empty = node('div', undefined, 'empty');
    empty.append(node('strong', games.length ? 'No matching games' : 'Add your first game'),
      node('p', games.length ? 'Try another title or system.' : 'Choose a .gba or .nds file from your device.'));
    container.append(empty);
  }
  for (const game of items) {
    const card = node('article', undefined, 'card');
    const played = game.lastPlayed ? new Date(game.lastPlayed).toLocaleDateString() : 'Never played';
    card.append(systemIcon(byId(game.system)), node('small', byId(game.system).name.toUpperCase()), node('h3', game.title),
      node('p', ((game.size / 1048576).toFixed(2)) + ' MB · ' + played));
    const supported = byId(game.system).status === 'available';
    const launch = node('button', supported ? '▶ Play' : 'Planned', 'primary');
    launch.disabled = !supported;
    launch.onclick = () => play(game);
    card.append(launch);
    {
      const remove = node('button', 'Remove');
      remove.onclick = async () => {
        if (!confirm('Remove “' + game.title + '” from the library? Your saves stay on this device.')) return;
        try { await removeGame(game.id); await refresh(); } catch (error) { report(error); }
      };
      card.append(remove);
    }
    container.append(card);
  }
}
function renderLibrary() {
  const items = games.filter(g => g.title.toLowerCase().includes($('search').value.toLowerCase()) &&
    (!$('systemFilter').value || g.system === $('systemFilter').value));
  const recentFirst = (a,b) => Number(new Date(b.lastPlayed || 0)) - Number(new Date(a.lastPlayed || 0));
  items.sort($('sort').value === 'name' ? (a,b) => a.title.localeCompare(b.title) : recentFirst);
  renderCards($('games'), items);
  document.querySelector('.filters').hidden = games.length < 2;
  const latest = games.filter(game => game.lastPlayed).sort(recentFirst)[0];
  $('resume').hidden = !latest;
  if (latest) {
    $('resume').textContent = 'Resume ' + latest.title;
    $('resume').onclick = () => play(latest);
  }
}
async function refresh() { games = await listGames(); renderLibrary(); }
for (const system of systems) $('systemFilter').add(new Option(system.name, system.id));
async function ingest(files) {
  for (const file of files) {
    try { await importROM(file); notify('Imported ' + file.name); }
    catch (error) { report(error); }
  }
  await refresh();
  location.hash = 'library';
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
document.ondrop = event => { event.preventDefault(); document.body.classList.remove('drag'); if(event.dataTransfer.files.length) ingest([...event.dataTransfer.files]).catch(report); };
$('exit').onclick = () => { stop(); location.hash = 'library'; };
for (const id of ['search','systemFilter','sort']) $(id).oninput = renderLibrary;
async function biosStatus() {
  const filenames = await listBIOS();
  const missing = requiredBIOS.filter(f => !filenames.includes(f));
  $('biosStatus').textContent = (missing.length ? 'Optional for direct boot · Missing ' + missing.join(', ') : 'DS firmware imported') +
    (filenames.length ? ' · Stored ' + filenames.join(', ') : '');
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
    $('pads').textContent = names.length ? names.join(', ') : 'Press a controller button to detect a connected gamepad.';
  } catch { $('pads').textContent = 'Gamepad detection is unavailable in this browser.'; }
}
window.addEventListener('gamepadconnected', pads);
window.addEventListener('gamepaddisconnected', pads);
window.addEventListener('hashchange', navigate);
navigate(); pads(); renderLibrary();
async function initialize() {
  const settings = await getSettings();
  dsDefaults.set(settings.ndsDisplay);
  $('stateLocation').value = settings.stateLocation;
  $('stateLocation').onchange = () => setSettings({stateLocation: $('stateLocation').value}).catch(report);
  $('scale').value = settings.scale;
  $('scale').onchange = () => setSettings({scale: $('scale').value}).catch(report);
  $('volume').value = Math.round(settings.volume * 100);
  for (const [code, label] of Object.entries(speedKeys)) $('speedKey').add(new Option(label,code));
  $('speedRatio').value = String(settings.speedRatio);
  $('speedRatio').onchange = () => setSettings({speedRatio: Number($('speedRatio').value)}).catch(report);
  $('speedKey').value = settings.speedKey;
  $('speedKey').onchange = () => setSettings({speedKey: $('speedKey').value}).catch(report);
  for (const key of ['pixelated','fullscreen','cheats']) $(key).checked = settings[key];
  for (const key of ['volume','pixelated','fullscreen','cheats']) $(key).onchange = () => {
    settings[key] = key === 'volume' ? Number($(key).value)/100 : $(key).checked;
    setSettings({[key]: settings[key]}).catch(report);
  };
  await Promise.all([refresh(), biosStatus()]);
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
  if (current && !$('pairDialog').open && isSpeedShortcut(event, activeSpeedKey)) {
    event.preventDefault();
    toggleSpeed();
  }
  if (event.key === 'Escape' && document.body.classList.contains('expanded')) leaveExpanded();
});
function closeMenu() {
  $('playActions').hidden = true;
  $('playMenu').setAttribute('aria-expanded', 'false');
}
$('playMenu').onclick = () => {
  $('playActions').hidden = !$('playActions').hidden;
  $('playMenu').setAttribute('aria-expanded', String(!$('playActions').hidden));
};
function leaveExpanded() {
  document.body.classList.remove('expanded');
  $('expand').textContent = 'Fullscreen';
  if (document.fullscreenElement === $('emulator')) document.exitFullscreen().catch(report);
}
$('expand').onclick = async () => {
  closeMenu();
  if (document.body.classList.contains('expanded')) { leaveExpanded(); return; }
  document.body.classList.add('expanded');
  $('expand').textContent = 'Leave fullscreen';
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
  dialog.querySelector('h2').textContent = id === 'bindSpeed' ? 'Set fast-forward button' : 'Identify buttons';
  identifyButtons(dialog, current.system,
    () => emulator.session?.frame.contentWindow.retroControls?.refreshPad(), id === 'bindSpeed');
};

$('watchHost').onclick = () => {
  closeMenu();
  try { stopWatch = openWatchHost(emulator.session?.frame); } catch (error) { report(error); }
};
