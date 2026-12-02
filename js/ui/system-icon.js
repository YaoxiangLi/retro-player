export function systemIcon(system) {
  const icon = document.createElement('div');
  icon.className = 'icon';
  icon.innerHTML = '<svg aria-hidden="true" viewBox="0 0 44 44" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linejoin="round">' +
    (system.screens !== 2 ? '<rect x="2" y="11" width="40" height="23" rx="7"/><rect x="12" y="15" width="19" height="14" rx="1"/><path d="M5 22h6m-3-3v6m26-1h2m1-5h2"/>' :
    '<rect x="7" y="3" width="30" height="18" rx="3"/><rect x="4" y="23" width="36" height="17" rx="3"/><path d="M13 7h18v10H13zm1 20h16v9H14z"/>') + '</svg>';
  return icon;
}
