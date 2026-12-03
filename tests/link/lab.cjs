const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const serialCartridge = require('./cartridge.cjs');
const {routeSignaling} = require('../watch.cjs');

async function run() {
  const browser = await require('playwright').chromium.launch();
  try {
    const [host,guest] = await Promise.all([browser.newPage(),browser.newPage()]);
    const trace = await routeSignaling(host,guest);
    for (const page of [host,guest]) page.on('pageerror',error=>console.error(error.message));
    const url = process.env.TEST_URL || 'http://localhost:8000/retro-player/';
    await host.goto(url+'tests/link/lab.html');
    async function chooseFiles(page,firstByte) {
      const save = Buffer.alloc(32768);
      save[0] = firstByte;
      await page.locator('#rom').setInputFiles({name:'Separate saves.gba',mimeType:'application/octet-stream',buffer:serialCartridge()});
      await page.locator('#save').setInputFiles({name:'Player.sav',mimeType:'application/octet-stream',buffer:save});
    }
    await chooseFiles(host,0x42);
    await host.locator('#join').click();
    await host.locator('#invite').waitFor();
    await guest.goto(await host.locator('#invite').inputValue());
    await chooseFiles(guest,0x73);
    await guest.locator('#consent').check();
    await guest.locator('#join').click();
    try { await host.locator('#allow').click({timeout:25000}); }
    catch (error) { throw Error('Link signaling: '+JSON.stringify(trace), {cause:error}); }
    await host.locator('#checkpoint').waitFor({timeout:25000});
    await host.bringToFront();
    await host.waitForTimeout(1200);
    await host.locator('#checkpoint').click();
    await host.locator('#status').filter({hasText:'checkpoint was confirmed'}).waitFor();
    for(const [page,expected] of [[host,[0x42,0x73]],[guest,[0x73,0x42]]]) {
      const [download] = await Promise.all([page.waitForEvent('download'),page.locator('#download').click()]);
      assert.deepEqual([...(await fs.readFile(await download.path())).subarray(0,2)],expected);
    }
    console.log('GBA qualification page hosted, joined, linked and independently downloaded both battery saves.');
  } finally { await browser.close(); }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
