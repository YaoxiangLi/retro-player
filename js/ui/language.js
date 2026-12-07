import chinese from './zh-CN.js';

const key='retro-player.language';
function readLanguage() {
  try {
    const saved=localStorage.getItem(key);
    if (saved==='zh-CN' || saved==='en') return saved;
  } catch { /* Browser preferences also work when local storage is disabled. */ }
  return /^zh\b/i.test(navigator.language) ? 'zh-CN' : 'en';
}
export const language=readLanguage();
document.documentElement.lang=language;

export function t(message,values) {
  const text=language==='zh-CN' && Object.hasOwn(chinese,message) ? chinese[message] : message;
  return values ? text.replace(/\{(\w+)\}/g,(match,name)=>Object.hasOwn(values,name)?values[name]:match) : text;
}

// Only visit application-owned markup before inserting game names, chat or form values.
export function localizeMarkup(root) {
  if (language==='en') return;
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node=walker.currentNode;
    if (node.parentElement.closest('script,style')) continue;
    const label=node.data.trim();
    if (Object.hasOwn(chinese,label)) node.data=node.data.replace(label,()=>t(label));
  }
  for (const el of [root,...root.querySelectorAll('[title],[aria-label],[placeholder]')]) {
    for (const attr of ['title','aria-label','placeholder']) {
      if (el.hasAttribute(attr)) el.setAttribute(attr,t(el.getAttribute(attr)));
    }
  }
}

export function initializeLanguage() {
  localizeMarkup(document.documentElement);
  const select=document.getElementById('language');
  if (!select) return;
  select.disabled=false;
  select.value=language;
  select.onchange=()=>{
    try { localStorage.setItem(key,select.value); }
    catch {
      select.value=language;
      document.getElementById('languageStatus').textContent=language==='en'?'Allow site storage to save your language.':'请允许网站保存数据以记住语言选择。';
      return;
    }
    location.reload();
  };
}
