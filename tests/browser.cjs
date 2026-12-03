// Run against a disposable localhost origin with the official runtime installed.


const assert = require('node:assert/strict');

// Original ARM program. Fill the mode 3 framebuffer red, or blue while A is held.
// The image contains no Nintendo logo, BIOS, or commercial cartridge data.
function cartridge() {
  const rom = Buffer.alloc(4096);
  rom.writeUInt32LE(0xea0000be, 0); // branch to sound initialization at 0x300
  rom.write('COLOR TEST', 0xa0);
  rom[0xb2] = 0x96;
  let sum = -0x19;
  for (let i = 0xa0; i <= 0xbc; i++) sum -= rom[i];
  rom[0xbd] = sum & 255;
  const code = [
    0xe59f002c, // ldr r0, =0x04000000
    0xe59f102c, // ldr r1, =0x0403 (mode 3 + BG2)
    0xe1c010b0, // strh r1,[r0]
    0xe5901130, // read KEYINPUT
    0xe3110001, // test A
    0xe3a0301f, // red
    0x03a03b1f, // if pressed, blue (31 << 10)
    0xe3a02406, // VRAM base
    0xe59f4014, // end address
    0xe0c230b2, // strh r3,[r2],#2
    0xe1520004, // cmp r2,r4
    0x1afffffc, // bne store
    0xeafffff5, // repeat from KEYINPUT
    0x04000000, 0x00000403, 0x06012c00
  ];
  code.forEach((word,i) => rom.writeUInt32LE(word,0xc0+i*4));
  // Enable the GBA master sound register, route channel 2 to both speakers,
  // select its duty/envelope, then trigger a repeating tone.
  const writes = [[0x84,0x80],[0x80,0x2277],[0x82,2],[0x68,0xf080],[0x6c,0x8700]];
  let offset = 0x300;
  function emit(word) { rom.writeUInt32LE(word >>> 0, offset); offset += 4; }
  emit(0xe3a00301); // r0 = I/O register base
  for (const [register,value] of writes) {
    emit(0xe59f1004); // r1 = literal following the branch
    emit(0xe1c010b0 | ((register & 0xf0) << 4) | (register & 15)); // strh
    emit(0xea000000); // skip literal
    emit(value);
  }
  emit(0xea000000 | (((0xc0 - offset - 8) / 4) & 0xffffff));
  return rom;
}

async function verifyGame(page, PNG) {
    const url = process.env.TEST_URL || 'http://localhost:8000/retro-player/';
    const errors = [];
    page.on('pageerror', error => {
      // Chromium headless can deny the optional screen-awake request.
      if (error.message === 'Wake Lock permission request denied') console.warn(error.message);
      else errors.push(error.message);
    });
    page.on('request', req => {
      if (/^https?:/.test(req.url()) && !req.url().startsWith(url)) errors.push('Unexpected request ' + req.url());
    });
    await page.addInitScript(() => {
      const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function(destination, ...args) {
        if (destination instanceof AudioDestinationNode) {
          window.audioMeter = this.context.createAnalyser();
          connect.call(this, window.audioMeter);
        }
        return connect.call(this, destination, ...args);
      };
      window.testPads = [];
      Object.defineProperty(navigator, 'getGamepads', {value: () => window.testPads});
    });
    await page.goto(url);
    const rom = cartridge();
    await page.locator('#romFiles').setInputFiles({name:'Color test.gba',mimeType:'application/octet-stream',buffer:rom});
    const button = page.locator('#games button.primary');
    await button.waitFor();
    await page.reload();
    await button.click();
    const screen = page.frameLocator('#screen iframe').locator('canvas').first();
    await screen.waitFor({timeout:120000});
    await page.locator('#speed:enabled').waitFor();
    const runtimeFrame = page.frames().find(frame => frame.url().endsWith('/player.html'));
    assert.equal(await runtimeFrame.evaluate(() => EJS_emulator.config.buttonOpts.cheat.visible), false);
    async function waitForColor(channel) {
      for (let i=0; i<40; i++) {
        const image = PNG.sync.read(await screen.screenshot());
        const center = 4*(Math.floor(image.height/2)*image.width+Math.floor(image.width/2));
        if (image.data[center+channel]>180 && image.data[center+2-channel]<70) return;
        await page.waitForTimeout(250);
      }
      throw Error('ROM did not render expected color for channel ' + channel);
    }
    await waitForColor(0);
    await page.locator('#speed').click();
    assert.equal(await page.locator('#speed').textContent(), '2×');
    await screen.click();
    await page.keyboard.press('f');
    assert.equal(await page.locator('#speed').textContent(), '1×');
    const player = page.frames().find(frame => frame.url().endsWith('/player.html'));
    await player.waitForFunction(() => {
      if (!window.audioMeter) return false;
      const samples = new Float32Array(audioMeter.fftSize);
      audioMeter.getFloatTimeDomainData(samples);
      return samples.some(value => Math.abs(value) > 0.004);
    }, null, {timeout:10000});
    await page.keyboard.down('z');
    await waitForColor(2);
    await page.keyboard.up('z');
    await waitForColor(0);
    await player.evaluate(() => {
      window.testPads = [{id:'QA Standard Pad',index:0,mapping:'standard',connected:true,
        axes:[0,0,0,0], buttons:Array.from({length:17},() => ({pressed:false,value:0}))}];
    });
    await page.waitForTimeout(100);
    await player.evaluate(() => { testPads[0].buttons[0] = {pressed:true,value:1}; });
    await waitForColor(2);
    await player.evaluate(() => { testPads[0].buttons[0] = {pressed:false,value:0}; });
    await waitForColor(0);
    await player.evaluate(() => { window.testPads = []; });
    await page.locator('#playMenu').click();
  await page.locator('#exit').click();
    await button.click();
    await page.locator('#speed:enabled').waitFor();
    await waitForColor(0);
    assert.equal(await page.locator('#screen iframe').count(),1);
    assert.deepEqual(errors,[]);
    console.log('Passed ROM import, reload, Blob launch, red/blue frame output, keyboard, virtual gamepad, non-silent Web Audio output and reopen.');

}
module.exports = {verifyGame};
if (require.main === module) {
  (async () => {
    const browser = await require('playwright').chromium.launch({args:['--enable-unsafe-swiftshader']});
    const PNG = require('pngjs').PNG;
    const url = process.env.TEST_URL || 'http://localhost:8000/retro-player/';
    const {verifySaves,verifyRestart,verifyTouch} = require('./player-saves.cjs');
    try {
      const storagePage = await browser.newPage();
      await storagePage.route('**/tests/data.js',route=>route.fulfill({
        path:require('node:path').join(__dirname,'data.js'),contentType:'text/javascript'
      }));
      await storagePage.goto(url);
      await storagePage.evaluate(async () => {
        await (await import('./tests/data.js')).testStorage(await import('./js/data.js'));
      });
      await storagePage.close();
      await require("./player-nds.cjs")(await browser.newPage(), PNG, url, {rotate:true});
      const touchContext = await browser.newContext(require('playwright').devices['Pixel 7']);
      await verifyTouch(await touchContext.newPage(),PNG,url);
      await touchContext.close();
      await require("./player-layout.cjs")(await browser.newPage(), url);
      await require('./network-options.cjs')(await browser.newPage(), url);
      const [host,guest] = await Promise.all([browser.newPage(),browser.newPage()]);
      const {routeSignalingAt,verifyWatch} = require('./watch.cjs');
      const altEndpoint = 'wss://signaling.test/peerjs';
      await host.addInitScript(endpoint=>localStorage.setItem('retro.watch.signaling',endpoint),altEndpoint);
      const trace = await routeSignalingAt(altEndpoint,host,guest);
      await verifyGame(host, PNG);
      await verifyWatch(host,guest,{trace});
      await Promise.all([host.close(),guest.close()]);
      await require('./link/room.cjs').verifyRoom(browser, url);
      await verifySaves(await browser.newPage(), PNG, url);
    } finally { await browser.close(); }
    const fs = require('node:fs/promises');
    const profile = await fs.mkdtemp(require('node:path').join(require('node:os').tmpdir(),'retro-qa-'));
    try { await verifyRestart(require('playwright').chromium,profile,PNG,url); }
    finally { await fs.rm(profile,{recursive:true,force:true}); }
  })().catch(error => { console.error(error); process.exitCode=1; });
}
