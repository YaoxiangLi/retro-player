export function sizePlayer(container, system, scale) {
    container.style.maxWidth = scale === 'fit'
      ? 'min(1280px, 100%)'
      : (Number(scale) * system.width) + 'px';
}
