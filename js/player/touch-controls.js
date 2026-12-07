import {t} from '../ui/language.js';
// Keep game input outside the canvas so DS taps still go directly to melonDS.
export function attachTouchControls(runtime, core) {
  const root = runtime.elements.parent;
  const controls = document.createElement('div');
  controls.className = 'touch-controls';
  controls.setAttribute('aria-label', t('Touch controls'));

  const left = group('touch-left');
  const right = group('touch-right');
  const system = group('touch-system');

  function group(className) {
    const element = document.createElement('div');
    element.className = className;
    controls.append(element);
    return element;
  }

  const held = new Map();
  function update(pointer, input) {
    const previous = held.get(pointer);
    if (previous === input) return;
    held.delete(pointer);
    if (previous !== undefined && ![...held.values()].includes(previous)) {
      runtime.gameManager.simulateInput(0, previous, 0);
      controls.querySelector('[data-input="' + previous + '"]').classList.remove('held');
    }
    if (input !== undefined) {
      held.set(pointer, input);
      runtime.gameManager.simulateInput(0, input, 1);
      controls.querySelector('[data-input="' + input + '"]').classList.add('held');
    }
  }

  function button(group, label, input, accessible = label) {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = t(label);
    element.dataset.input = input;
    element.setAttribute('aria-label', t(accessible));
    group.append(element);
  }

  const directions = group('touch-directions');
  left.append(directions);
  for (const [label, input, name] of [['↑',4,'Up'],['←',6,'Left'],['↓',5,'Down'],['→',7,'Right']]) {
    button(directions,label,input,name);
  }
  button(left,'L',10);
  button(right,'R',11);
  const face = group('touch-face');
  right.append(face);
  if (core === 'nds') button(face,'X',9);
  button(face,'B',0);
  button(face,'A',8);
  if (core === 'nds') button(face,'Y',1);
  button(system,'Select',2);
  button(system,'Start',3);

  function targetInput(target) {
    const value = target?.closest('button[data-input]');
    return value && controls.contains(value) ? Number(value.dataset.input) : undefined;
  }
  controls.addEventListener('click', event => {
    const input = targetInput(event.target);
    if (event.detail !== 0 || input === undefined) return;
    update('keyboard', input);
    setTimeout(() => update('keyboard'), 100);
  });
  controls.addEventListener('pointerdown', event => {
    const input = targetInput(event.target);
    if (input === undefined) return;
    event.preventDefault();
    controls.setPointerCapture(event.pointerId);
    update(event.pointerId,input);
  });
  controls.addEventListener('pointermove', event => {
    if (!controls.hasPointerCapture(event.pointerId)) return;
    update(event.pointerId,targetInput(document.elementFromPoint(event.clientX,event.clientY)));
  });
  for (const name of ['pointerup','pointercancel','lostpointercapture']) {
    controls.addEventListener(name,event=>update(event.pointerId));
  }
  function release() { for (const pointer of held.keys()) update(pointer); }
  window.addEventListener('blur',release);
  document.addEventListener('visibilitychange',()=>{if (document.hidden) release();});
  root.append(controls);

  const touch = matchMedia('(any-pointer: coarse)');
  function resize() {
    const viewport = parent === window ? window : parent;
    root.classList.toggle('touch-landscape',viewport.innerWidth > viewport.innerHeight);
  }
  window.addEventListener('resize',resize);
  resize();

  return connected => {
    if (connected) release();
    root.classList.toggle('touch-active',!connected && (touch.matches || navigator.maxTouchPoints > 0));
  };
}
