export const dsLayouts = {
  auto: 'Automatic', 'Top/Bottom': 'Top above touch', 'Bottom/Top': 'Touch above top',
  'Left/Right': 'Top left, touch right', 'Right/Left': 'Touch left, top right',
  'Hybrid Top': 'Larger top screen', 'Hybrid Bottom': 'Larger touch screen',
  'Top Only': 'Top only', 'Bottom Only': 'Touch only'
};
export const defaultDsDisplay = {layout:'auto', scale:100, x:50, y:50};

export function attachDsDisplay(runtime, initial) {
  const {game, canvas, gameManager} = runtime;
  let settings = initial;
  let layout, refresh;

  function fit() {
    const {clientWidth:width, clientHeight:height} = game;
    const aspect = gameManager.getVideoDimensions('aspect');
    if (!width || !height || !(aspect > 0)) return;
    const fittedWidth = Math.min(width, height * aspect) * settings.scale / 100;
    const fittedHeight = fittedWidth / aspect;
    Object.assign(canvas.style, {
      position:'absolute',
      width:fittedWidth + 'px',
      height:fittedHeight + 'px',
      left:(width - fittedWidth) * settings.x / 100 + 'px',
      top:(height - fittedHeight) * settings.y / 100 + 'px'
    });
  }

  function apply() {
    if (!game.clientHeight) return;
    const wide = parent.innerWidth > parent.innerHeight && game.clientWidth > game.clientHeight * 4 / 3;
    const next = settings.layout === 'auto' ? (wide ? 'Left/Right' : 'Top/Bottom') : settings.layout;
    if (next !== layout) {
      layout = next;
      gameManager.setVariable('melonds_screen_layout',layout);
      clearInterval(refresh);
      let attempts = 0;
      // The next emulated frame may change the aspect reported by the core.
      refresh = setInterval(() => {
        fit();
        if (++attempts === 8) clearInterval(refresh);
      },100);
    }
    fit();
  }

  new ResizeObserver(apply).observe(game);
  apply();
  return next => {
    settings = next;
    apply();
  };
}
