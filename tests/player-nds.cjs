// Original homebrew. ARM9 turns on the LCD engines and displays a red backdrop.
function cartridge() {
  const rom = Buffer.alloc(0x20000);
  rom.write('DS COLOR');
  rom.write('####01', 12);
  const cpu = (header, offset, address, code) => {
    [offset, address, address, code.length * 4].forEach((v, i) =>
      rom.writeUInt32LE(v, header + i * 4));
    code.forEach((v, i) => rom.writeUInt32LE(v, offset + i * 4));
  };
  // Keep executable bytes beyond the cartridge secure area.
  cpu(0x20, 0x8000, 0x02000000, [
    0xe59f0024, 0xe59f1024, 0xe1c010b0, // POWCNT1
    0xe3a00301, 0xe3a01801, 0xe5801000, // normal display mode
    0xe3a00405, 0xe3a0101f, 0xe1c010b0, // red backdrop at 0x05000000
    0xeafffffe, 0xe1a00000, 0x04000304, 0x0000820f
  ]);
  cpu(0x30, 0x10000, 0x03800000, [0xeafffffe]);
  rom.writeUInt32LE(rom.length, 0x80);
  rom.writeUInt32LE(0x4000, 0x84);
  function crc(bytes) {
    let sum = 0xffff;
    for (const value of bytes) {
      sum ^= value;
      for (let bit = 0; bit < 8; bit++) sum = (sum >>> 1) ^ (sum & 1 ? 0xa001 : 0);
    }
    return sum;
  }
  rom.writeUInt16LE(crc(rom.subarray(0xc0, 0x15c)), 0x15c);
  rom.writeUInt16LE(crc(rom.subarray(0, 0x15e)), 0x15e);
  return rom;
}

module.exports = async function verifyDS(page, PNG, url, {rotate = false} = {}) {
  page.on('pageerror', error => console.error('DS:', error.message));
  await page.goto(url);
  await page.locator('#romFiles').setInputFiles({
    name: 'Dual screen.nds', mimeType: 'application/octet-stream', buffer: cartridge()
  });
  try { await page.locator('#games button.primary').click({timeout:12000}); }
  catch (error) { throw Error('DS import failed: ' + await page.locator('#notice').textContent(), {cause:error}); }
  const canvas = page.frameLocator('#screen iframe').locator('canvas').first();
  await canvas.waitFor({timeout:120000});
  for (let attempt = 0; attempt < 60; attempt++) {
    const {data,width,height} = PNG.sync.read(await canvas.screenshot());
    let red = 0;
    for (let p = 0; p < data.length; p += 4) {
      if (data[p] > 180 && data[p+1] < 75 && data[p+2] < 75) red++;
    }
    if (red > width * height / 8) {
      if (rotate) {
        const frame = page.frames().find(item => item.url().endsWith('/player.html'));
        for (const [w,h,sideBySide] of [[390,844,false],[844,390,true],[820,1180,false]]) {
          await page.setViewportSize({width:w,height:h});
          try {
            await frame.waitForFunction(({wide,verifyAspect}) => {
              const manager = EJS_emulator.gameManager;
              const aspect = manager.getVideoDimensions('aspect');
              if (verifyAspect) return aspect > 0 && (aspect > 1) === wide;
              const layout = wide ? 'Left/Right' : 'Top/Bottom';
              const bounds = EJS_emulator.canvas.getBoundingClientRect();
              return bounds.width > 0 && bounds.height <= innerHeight &&
                manager.getCoreOptions().includes('melonds_screen_layout|' + layout + ';');
            }, {wide:sideBySide,verifyAspect:rotate === true}, {timeout:12000});
          } catch (error) {
            const layout = await frame.evaluate(() => ({
              viewport:[parent.innerWidth,parent.innerHeight],
              screen:[EJS_emulator.game.clientWidth,EJS_emulator.game.clientHeight],
              aspect:EJS_emulator.gameManager.getVideoDimensions('aspect'),
              option:EJS_emulator.gameManager.getCoreOptions().split('\n').find(line=>line.startsWith('melonds_screen_layout')),
              controls:EJS_emulator.elements.parent.className
            }));
            throw Error('DS rotation failed at ' + w + ' × ' + h + ' ' + JSON.stringify(layout), {cause:error});
          }
        }
        console.log(rotate === true ? 'Verified DS core changed screen arrangement on rotation.' :
          'Verified DS canvas fits after rotation and the core received the requested layout.');
      }
      await page.close();
      return;
    }
    if (attempt === 59) console.log({width, height, red, status: await page.locator('#state').textContent()});
    await page.waitForTimeout(250);
  }
  throw Error('Nintendo DS cartridge did not render its red backdrop');
};
module.exports.cartridge = cartridge;
