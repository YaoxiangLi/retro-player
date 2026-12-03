// Exercise the actual browser engine at narrow, folded, unfolded and tablet sizes.
const assert = require('node:assert/strict');
async function run() {
  const browser = await require('playwright')[process.argv[2]].launch({headless:false});
  try {
    const url = process.env.TEST_URL || 'http://localhost:8000/retro-player/';
    const page = await browser.newPage();
    page.on('console', m=>{ if (m.type() === 'error') console.error(m.text()); });
    await page.goto(url);
    for (const width of [375, 390, 768, 820, 1366]) {
      await page.setViewportSize({width,height:820});
      assert.equal(await page.locator('#library').isVisible(), true);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await page.getByRole('link',{name:'Settings',exact:true}).click();
      await page.getByRole('link',{name:'Game Library',exact:true}).click();
    }
    await page.locator('#offlineStatus').filter({hasText:'Ready offline'}).waitFor({timeout:90000});
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    // Turn off the origin itself; WebKit's automation-level offline switch
    // also disables some service-worker navigations.
    process.kill(Number(process.env.TEST_SERVER_PID), 'SIGTERM');
    await page.reload();
    await require('./player-nds.cjs')(page, require('pngjs').PNG, url, {rotate:process.argv[2] === 'firefox' ? 'viewport' : true});
    console.log('Verified responsive navigation, offline launch and DS video in ' + process.argv[2]);
  } finally { await browser.close(); }
}
run().catch(error => {console.error(error);process.exitCode=1;});
