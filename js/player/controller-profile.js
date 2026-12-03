// Use physical input indices so different Bluetooth modes can keep separate mappings.
const actions = [[8,'A'], [0,'B'], [9,'X'], [1,'Y'], [4,'Up'], [5,'Down'], [6,'Left'],
  [7,'Right'], [10,'L'], [11,'R'], [3,'Start'], [2,'Select'], [27,'Fast-forward']];
const gamepads = () => {
  try { return Array.from(navigator.getGamepads?.() || []).filter(Boolean); }
  catch { return []; }
};
const key = (pad, core) => 'retro.controller.v1.' + JSON.stringify([pad.id, pad.mapping, core]);

function inputs(pad) {
  const pressed = new Set();
  pad.buttons.forEach((button, i) => { if (button.pressed || button.value > 0.5) pressed.add('button' + i); });
  pad.axes.forEach((axis, i) => { if (Math.abs(axis) > 0.65) pressed.add('axis' + i + Math.sign(axis)); });
  return pressed;
}
export function identifyButtons(dialog, core, refresh) {
  const steps = actions.filter(([id]) => core === 'nds' || (id !== 1 && id !== 9));
  const prompt = dialog.querySelector('p');
  const skip = dialog.querySelector('#skipPad');
  const mapping = {};
  let step = -1, chosen, released = false, raf;
  const advance = () => {
    released = false;
    if (++step === steps.length) {
      try {
        localStorage.setItem(key(chosen, core), JSON.stringify(mapping));
        refresh();
        dialog.close();
      } catch { prompt.textContent = 'Controller settings could not be saved on this device.'; }
      return;
    }
    prompt.textContent = 'Press ' + steps[step][1] + ' on ' + chosen.id;
  };
  const poll = () => {
    if (!dialog.open || step >= steps.length) return;
    const pads = gamepads();
    if (!chosen) {
      chosen = pads.find(pad => pad.buttons.some(button => button.pressed));
      if (chosen) { skip.disabled = false; advance(); }
    } else {
      const pad = pads.find(pad => pad.id === chosen.id && pad.index === chosen.index);
      if (!pad) { prompt.textContent = 'Controller disconnected. Close and start again.'; skip.disabled = true; return; }
      const held = inputs(pad);
      if (!held.size) released = true;
      if (released && held.size === 1) {
        const [input] = held;
        if (Object.values(mapping).includes(input)) {
          prompt.textContent = 'Already assigned. Choose another button for ' + steps[step][1];
          released = false;
        } else { mapping[steps[step][0]] = input; advance(); }
      }
    }
    raf = requestAnimationFrame(poll);
  };
  skip.disabled = true;
  skip.onclick = advance;
  dialog.querySelector('#closePad').onclick = () => dialog.close();
  dialog.addEventListener('close', () => cancelAnimationFrame(raf), {once:true});
  prompt.textContent = 'Press any button on the controller you want to identify.';
  dialog.showModal();
  poll();
}

export function attachControls(runtime, core) {
  let active = '', profile, previous = new Set();
  const manager = runtime.gameManager;
  const speed = enabled => {
    manager.setFastForwardRatio(2);
    runtime.isFastForward = enabled;
    manager.toggleFastForward(Number(enabled));
    parent.dispatchEvent(new CustomEvent('retro-speed', {detail:enabled}));
    return enabled;
  };
  const toggleSpeed = () => speed(!runtime.isFastForward);
  const release = () => {
    for (const id of previous) if (id !== 27) manager.simulateInput(0, id, 0);
    previous.clear();
  };
  function poll() {
    const pads = gamepads();
    const pad = pads.find(p => p.id + '_' + p.index === active) || pads[0];
    const id = pad ? pad.id + '_' + pad.index : '';
    if (id !== active) {
      release();
      active = id;
      profile = null;
      if (pad) {
        try { profile = JSON.parse(localStorage.getItem(key(pad, core))); } catch { /* Standard bindings remain available. */ }
      }
      document.documentElement.classList.toggle('physical-controller', Boolean(pad));
    }
    if (pad && runtime.gamepadSelection) {
      // Identified pads feed their physical values directly into player one.
      runtime.gamepadSelection[0] = profile ? '' : id;
      if (profile) {
        const current = new Set();
        const held = inputs(pad);
        for (const [button, input] of Object.entries(profile)) {
          const action = Number(button);
          if (held.has(input)) current.add(action);
          if (previous.has(action) === current.has(action)) continue;
          if (action !== 27) manager.simulateInput(0, action, Number(current.has(action)));
          else if (current.has(action)) toggleSpeed();
        }
        previous = current;
      }
    }
    requestAnimationFrame(poll);
  }
  speed(false);
  poll();
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') parent.dispatchEvent(new Event('retro-exit-expanded'));
    if (event.code === 'KeyF' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey &&
        !runtime.isPopupOpen() && runtime.settingsMenu.style.display === 'none') {
      event.preventDefault();
      toggleSpeed();
    }
  });
  window.retroControls = {toggleSpeed, refreshPad() { active = ''; }};
}
