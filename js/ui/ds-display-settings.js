import {t} from './language.js';
import {defaultDsDisplay, dsLayouts} from '../player/ds-display.js';

export function addDsDisplaySettings(container, onChange, onClose) {
  const help = document.createElement('p');
  help.textContent = t('Size and position apply to the whole display. Use the arrangement to move or enlarge an individual screen.');
  container.append(help);
  const fields = {};
  for (const [key,label,options] of [
    ['layout','Screen arrangement',Object.entries(dsLayouts)],
    ['scale','Display size'],
    ['x','Horizontal position'],
    ['y','Vertical position']
  ]) {
    const row = document.createElement('label');
    row.textContent = t(label);
    const input = document.createElement(options ? 'select' : 'input');
    if (options) {
      for (const [value,text] of options) input.add(new Option(t(text),value));
    } else {
      Object.assign(input,{type:'range', min:key === 'scale' ? 50 : 0, max:100, step:5});
    }
    fields[key] = input;
    row.append(input);
    container.append(row);
  }
  function set(display) {
    for (const [key,input] of Object.entries(fields)) input.value = display[key];
  }
  function read() {
    return {layout:fields.layout.value, scale:+fields.scale.value, x:+fields.x.value, y:+fields.y.value};
  }
  container.addEventListener('input',()=>onChange(read()));
  function button(label, onClick) {
    const item = document.createElement('button');
    item.type = 'button';
    item.textContent = t(label);
    item.onclick = onClick;
    container.append(item);
  }
  button('Reset layout',()=>{set(defaultDsDisplay);onChange(read());});
  if (onClose) button('Done',onClose);
  return {set};
}
