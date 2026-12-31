import {t} from '../ui/language.js';
import {isSpeedShortcut} from '../storage/settings-manager.js';

// Use physical input indices so different Bluetooth modes can keep separate mappings.
const actions = [[8,'A'], [0,'B'], [9,'X'], [1,'Y'], [4,'Up'], [5,'Down'], [6,'Left'],
  [7,'Right'], [10,'L'], [11,'R'], [3,'Start'], [2,'Select'], [27,'Fast-forward']];
const gamepads = () => {
  try { return Array.from(navigator.getGamepads?.() || []).filter(Boolean); }
  catch { return []; }
};
const key = (pad, core) => 'retro.controller.v1.' + JSON.stringify([pad.id, pad.mapping, core]);

const speedBindingKey = pad => 'retro.controller.speed.v1.' + JSON.stringify([pad.id, pad.mapping]);

function inputs(pad) {
  const pressed = new Set();
  pad.buttons.forEach((button, i) => { if (button.pressed || button.value > 0.5) pressed.add('button' + i); });
  pad.axes.forEach((axis, i) => { if (Math.abs(axis) > 0.65) pressed.add('axis' + i + Math.sign(axis)); });
  return pressed;
}
export function identifyButtons(dialog, core, refresh, speedOnly = false) {
  const steps = speedOnly ? [[27,'the button for fast-forward']] : actions.filter(([id]) => core === 'nds' || (id !== 1 && id !== 9));
  const skipLabel = speedOnly ? 'Clear shortcut' : 'Skip';
  const prompt = dialog.querySelector('p');
  const skip = dialog.querySelector('#skipPad');
  const mapping = {};
  let step = -1, chosen, released = false, raf;
  const advance = () => {
    released = false;
    if (++step === steps.length) {
      try {
        if (speedOnly) localStorage.setItem(speedBindingKey(chosen), mapping[27] || '');
        else {
          localStorage.setItem(key(chosen, core), JSON.stringify(mapping));
          localStorage.removeItem(speedBindingKey(chosen));
        }
        refresh();
        dialog.close();
      } catch { prompt.textContent = t('Controller settings could not be saved on this device.'); }
      return;
    }
    prompt.textContent = t('Press {button} on {controller}',{button:t(steps[step][1]),controller:chosen.id});
  };
  const poll = () => {
    if (!dialog.open || step >= steps.length) return;
    const pads = gamepads();
    if (!chosen) {
      chosen = pads.find(pad => pad.buttons.some(button => button.pressed));
      if (chosen) { skip.disabled = false; advance(); }
    } else {
      const pad = pads.find(pad => pad.id === chosen.id && pad.index === chosen.index);
      if (!pad) { prompt.textContent = t('Controller disconnected. Close and start again.'); skip.disabled = true; return; }
      const held = inputs(pad);
      if (!held.size) released = true;
      if (released && held.size === 1) {
        const [input] = held;
        if (Object.values(mapping).includes(input)) {
          prompt.textContent = t('Already assigned. Choose another button for {button}',{button:t(steps[step][1])});
          released = false;
        } else { mapping[steps[step][0]] = input; advance(); }
      }
    }
    raf = requestAnimationFrame(poll);
  };
  skip.textContent = t(skipLabel);
  skip.disabled = true;
  skip.onclick = advance;
  dialog.querySelector('#closePad').onclick = () => dialog.close();
  dialog.addEventListener('close', () => cancelAnimationFrame(raf), {once:true});
  prompt.textContent = t('Press any button on the controller you want to identify.');
  dialog.showModal();
  poll();
}

export function attachControls(runtime, core, settings, updateTouch) {
  const {speedKey:shortcut, speedRatio:ratio, resetKey} = settings;
  let active = '', profile, speedBinding, speedHeld = false, previous = new Set();
  const fullscreenSpeed = document.createElement('button');
  fullscreenSpeed.className = 'fullscreen-speed';
  fullscreenSpeed.setAttribute('aria-label',t('Fast-forward'));
  runtime.elements.parent.append(fullscreenSpeed);
  const manager = runtime.gameManager;
  const speed = enabled => {
    manager.setFastForwardRatio(ratio);
    runtime.isFastForward = enabled;
    manager.toggleFastForward(Number(enabled));
    const activeRatio = enabled ? ratio : 1;
    fullscreenSpeed.textContent = activeRatio + '×';
    fullscreenSpeed.setAttribute('aria-pressed', String(enabled));
    parent.dispatchEvent(new CustomEvent('retro-speed', {detail:activeRatio}));
    return activeRatio;
  };
  const toggleSpeed = () => speed(!runtime.isFastForward);
  fullscreenSpeed.onclick = toggleSpeed;

  // EmulatorJS sends action 27 on both press and release. Route its legacy
  // Control Settings binding through the same toggle as Retro Player's binding.
  const simulateInput = manager.simulateInput.bind(manager);
  const nativeSpeedHeld = new Set();
  manager.simulateInput = (player, action, value) => {
    if (action !== 27 || runtime.isNetplay) return simulateInput(player, action, value);
    if (!value) {
      nativeSpeedHeld.delete(player);
      return;
    }
    if (nativeSpeedHeld.has(player)) return;
    nativeSpeedHeld.add(player);
    // The dedicated binding takes priority when both menus have a binding.
    if (!speedBinding) toggleSpeed();
  };
  const release = () => {
    for (const id of previous) manager.simulateInput(0, id, 0);
    previous.clear();
  };
  function poll() {
    const pads = gamepads();
    const pad = pads.find(p => p.id + '_' + p.index === active) || pads[0];
    const id = pad ? pad.id + '_' + pad.index : '';
    if (id !== active) {
      release();
      active = id;
      profile = speedBinding = null;
      nativeSpeedHeld.clear();
      if (pad) {
        try {
          profile = JSON.parse(localStorage.getItem(key(pad, core)));
          speedBinding = localStorage.getItem(speedBindingKey(pad)) ?? profile?.[27];
        } catch { /* Standard bindings remain available. */ }
      }
      speedHeld = Boolean(pad && speedBinding && inputs(pad).has(speedBinding));
      document.documentElement.classList.toggle('physical-controller', Boolean(pad));
      updateTouch(Boolean(pad));
      if (runtime.gamepadSelection && pad) runtime.gamepadSelection[0] = profile ? '' : id;
    }
    if (pad && runtime.gamepadSelection) {
      const held = profile || speedBinding ? inputs(pad) : null;
      const pressed = Boolean(held?.has(speedBinding));
      if (pressed && !speedHeld && !parent.document.querySelector('#pairDialog')?.open) toggleSpeed();
      speedHeld = pressed;
      if (profile) {
        // The native GamepadHandler can also claim a slot on its first poll.
        runtime.gamepadSelection[0] = '';
        const current = new Set();
        for (const [button, input] of Object.entries(profile)) {
          const action = Number(button);
          if (action === 27) continue;
          if (held.has(input)) current.add(action);
          if (previous.has(action) === current.has(action)) continue;
          manager.simulateInput(0, action, Number(current.has(action)));
        }
        previous = current;
      }
    }
    requestAnimationFrame(poll);
  }
  speed(false);
  updateTouch(false);
  poll();
  // A tab switch can swallow the keyup for a held rewind key.
  function releaseRewind() {
    if (runtime.rewindEnabled) manager.simulateInput(0, 28, 0);
  }
  window.addEventListener('blur', releaseRewind);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) releaseRewind();
  });
  function resetShortcut(event) {
    if (!resetKey || event.code !== 'KeyR' || event.shiftKey !== (resetKey === 'Shift+KeyR') ||
        event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.isComposing ||
        event.defaultPrevented || event.target.closest?.('input, select, textarea, [contenteditable]') ||
        parent.document.querySelector('dialog[open]') || runtime.isNetplay || runtime.isPopupOpen() ||
        runtime.settingsMenu.style.display !== 'none') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    releaseRewind();
    manager.restart();
  }
  window.addEventListener('keydown', resetShortcut, true);
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') parent.dispatchEvent(new Event('retro-exit-expanded'));
    if (isSpeedShortcut(event, shortcut) &&
        !runtime.isPopupOpen() && runtime.settingsMenu.style.display === 'none') {
      event.preventDefault();
      event.stopImmediatePropagation();
      toggleSpeed();
    }
  }, true);
  window.retroControls = {toggleSpeed, resetShortcut, refreshPad() { active = ''; }};
}
