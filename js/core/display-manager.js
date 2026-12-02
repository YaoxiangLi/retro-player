export function sizePlayer(container, system, scale) {
    container.style.maxWidth = scale === 'fit'
      ? 'min(1050px, ' + (80 * system.aspectRatio) + 'vh)'
      : (Number(scale) * system.width) + 'px';
}
