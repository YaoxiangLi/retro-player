// Original minimal GBA program. A stores 1 in cartridge SRAM, B stores 0.
// The framebuffer is blue when SRAM contains 1, and red otherwise.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');

function sramCartridge() {
  const rom = Buffer.alloc(4096);
  rom.writeUInt32LE(0xea00002e, 0); // branch to 0xc0
  rom.write('SRAM COLORS', 0xa0);
  rom[0xb2] = 0x96;
  let sum = -0x19;
  for (let i = 0xa0; i <= 0xbc; i++) sum -= rom[i];
  rom[0xbd] = sum & 255;

  const code = [
    0xe3a00301, // mov r0, #0x04000000 (I/O)
    0xe59f1048, // ldr r1, display mode constant
    0xe1c010b0, // strh r1,[r0]
    0xe3a0440e, // mov r4, #0x0e000000 (SRAM)
    0xe5d45000, // load saved progress from SRAM at boot
    0xe5901130, // read KEYINPUT
    0xe3110001, // test A
    0x03a05001, // if pressed, mov r5,#1
    0x05c45000, // if pressed, strb r5,[r4]
    0xe3110002, // test B
    0x03a05000, // if pressed, mov r5,#0
    0x05c45000, // if pressed, strb r5,[r4]
    0xe3550001, // cmp r5,#1
    0xe3a0301f, // red
    0x03a03b1f, // blue
    0xe3a02406, // mov r2,#0x06000000 (framebuffer)
    0xe59f6010, // ldr r6, framebuffer end
    0xe0c230b2, // strh r3,[r2],#2
    0xe1520006, // cmp r2,r6
    0x1afffffc, // bne store
    0xeaffffef, // b read KEYINPUT
    0x00000403, 0x06012c00
  ];
  code.forEach((word, index) => rom.writeUInt32LE(word, 0xc0 + index * 4));
  rom.write('SRAM_V113', 0x200);
  return rom;
}

async function verifySaves(page, PNG, url) {
  page.setDefaultTimeout(7000);
  await page.goto(url);
  await page.locator('#romFiles').setInputFiles({
    name: 'SRAM Colors.gba', mimeType: 'application/octet-stream', buffer: sramCartridge()
  });
  const play = page.locator('#games button.primary').first();
  await play.click();
  const frame = page.frameLocator('#screen iframe');
  const screen = frame.locator('canvas').first();
  const button = label => frame.locator('button').filter({hasText: new RegExp('^' + label + '$')});
  async function click(label) {
    console.log('Testing',label);
    await screen.hover();
    await button(label).click({ force: true });
  }
  async function color(channel) {
    for (let i = 0; i < 40; i++) {
      const image = PNG.sync.read(await screen.screenshot({timeout: 90000}));
      const center = 4 * (Math.floor(image.height / 2) * image.width + Math.floor(image.width / 2));
      if (image.data[center + channel] > 180 && image.data[center + 2 - channel] < 70) return;
      await page.waitForTimeout(200);
    }
    throw Error('Expected ' + (channel ? 'blue' : 'red') + ' SRAM framebuffer');
  }
  async function setColor(key, channel) {
    await screen.click();
    await page.keyboard.down(key);
    try { await color(channel); }
    finally { await page.keyboard.up(key); }
  }

  await color(0);
  await page.waitForTimeout(1500);
  await setColor('z', 2);
  await page.keyboard.down('b');
  try { await color(0); }
  finally { await page.keyboard.up('b'); }
  await setColor('z', 2);
  await click('Pause');
  await page.locator('#state').filter({hasText:'Paused'}).waitFor();
  await click('Play');
  await screen.click();
  await page.keyboard.press('1');
  await setColor('x',0);
  await page.keyboard.press('2');
  await color(2);
  await page.keyboard.press('Shift+r');
  await color(2);
  await click('Restart');
  await color(2);
  await click('Enter Fullscreen');
  await page.waitForFunction(() => !!document.fullscreenElement, null, {timeout: 4000});
  const fullscreenSpeed = frame.locator('.fullscreen-speed');
  await fullscreenSpeed.click();
  assert.equal(await fullscreenSpeed.textContent(), '2×');
  await screen.click();
  await page.keyboard.press('f');
  assert.equal(await fullscreenSpeed.textContent(), '1×');
  await click('Exit Fullscreen');

  const [battery] = await Promise.all([page.waitForEvent('download'), click('Export Save File')]);
  assert.equal(battery.suggestedFilename(),'SRAM Colors.sav');
  const batteryBytes = await fs.readFile(await battery.path());
  assert.equal(batteryBytes[0], 1);
  await click('Save State');
  await frame.getByText('SAVE SAVED TO BROWSER', {exact:true}).waitFor();
  await setColor('x', 0);
  await click('Load State');
  await color(2);
  await setColor('x', 0);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), click('Import Save File')]);
  await chooser.setFiles({name:battery.suggestedFilename(),mimeType:'application/octet-stream',buffer:batteryBytes});
  await color(2);

  await page.locator('#playMenu').click();
  await page.locator('#exit').click();
  await page.getByRole('link', {name:'Settings',exact:true}).click();
  await page.locator('#stateLocation').selectOption('download');
  await page.getByRole('link', {name:'Game Library',exact:true}).click();
  await play.click();
  await page.locator('#speed:enabled').waitFor();
  await color(2);
  const [snapshot] = await Promise.all([page.waitForEvent('download'), click('Save State')]);
  assert.equal(snapshot.suggestedFilename(),'SRAM Colors.state');
  const stateBytes = await fs.readFile(await snapshot.path());
  assert.ok(stateBytes.length > 0);
  await setColor('x', 0);
  const [stateChooser] = await Promise.all([page.waitForEvent('filechooser'), click('Load State')]);
  await stateChooser.setFiles({name:snapshot.suggestedFilename(),mimeType:'application/octet-stream',buffer:stateBytes});
  await color(2);

  // Loading state restores the CPU register. Write cartridge SRAM explicitly
  // before checking battery persistence on the next boot.
  await setColor('x', 0);
  await setColor('z', 2);
  await page.locator('#playMenu').click();
  await page.locator('#exit').click();
  await play.click();
  await page.locator('#speed:enabled').waitFor();
  await color(2);
  console.log('Verified pause/resume, fullscreen, browser state restore, battery export/import, and reopen.');
}

module.exports = {verifySaves};

// Verify storage with a real browser process restart and a second same-name ROM.
async function verifyRestart(chromium, profile, PNG, url, launchOptions = {}) {
  const open = () => chromium.launchPersistentContext(profile, {headless:true,...launchOptions});
  let context = await open();
  const play = page => page.locator('#games button.primary').first().click();
  const upload = (page,buffer) => page.locator('#romFiles').setInputFiles({
    name:'Twin.gba', mimeType:'application/octet-stream', buffer
  });
  async function checkColor(page, channel) {
    const canvas = page.frameLocator('#screen iframe').locator('canvas').first();
    for (let attempt=0; attempt<35; attempt++) {
      const image = PNG.sync.read(await canvas.screenshot());
      const offset = (Math.floor(image.width/2)+Math.floor(image.height/2)*image.width)*4;
      if (image.data[offset+channel]>180 && image.data[offset+2-channel]<50) return;
      await page.waitForTimeout(150);
    }
    throw Error('Unexpected SRAM after lifecycle transition');
  }
  try {
    let page = context.pages()[0];
    await page.goto(url);
    const rom = sramCartridge();
    await upload(page,rom);
    await play(page);
    await checkColor(page,0);
    await page.frameLocator('#screen iframe').locator('canvas').first().click();
    await page.keyboard.down('z');
    await checkColor(page,2);
    await page.keyboard.up('z');
    // Allow one configured automatic battery-save interval before refreshing.
    await page.waitForTimeout(32000);
    await checkColor(page,2);
    await page.reload();
    await page.locator('#speed:enabled').waitFor();
    await checkColor(page,2);
    await context.close();
    context = await open();
    page = context.pages()[0];
    await page.goto(url+'#library');
    await play(page);
    await checkColor(page,2);
    const twin = Buffer.from(rom);
    twin[0x300] = 1; // same filename and program, distinct content identity
    await upload(page,twin);
    await page.locator('#games article').filter({hasText:'Never played'}).locator('button.primary').click();
    await checkColor(page,0);
    assert.equal(await page.locator('#screen iframe').count(),1);
    console.log('Verified battery save across refresh and browser restart, plus same-name game isolation.');
  } finally { await context.close(); }
}
module.exports.verifyRestart = verifyRestart;

async function verifyTouch(page, PNG, url) {
  await page.goto(url);
  await page.locator('#romFiles').setInputFiles({
    name:'Touch test.gba', mimeType:'application/octet-stream', buffer:sramCartridge()
  });
  await page.locator('#games button.primary').first().tap();
  const frame = page.frameLocator('#screen iframe');
  await frame.getByText('Start Game',{exact:true}).tap();
  const canvas = frame.locator('canvas').first();
  await canvas.waitFor();
  const key = frame.locator('.touch-controls').getByRole('button',{name:'A',exact:true});
  // Wait for startup layout and touch controls to settle before sampling coordinates.
  await page.locator('#speed:enabled').waitFor();
  // A visible canvas precedes cartridge execution. Wait for its red boot frame.
  function hasCartridgeColor(image, channel) {
    // Portrait mode reserves the lower part of the canvas for controls.
    let count = 0;
    for (let p = 0; p < image.data.length; p += 16) {
      if (image.data[p + channel] > 180 && image.data[p + 2 - channel] < 70) count++;
    }
    return count > image.width * image.height / 40;
  }
  let booted = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    const frame = PNG.sync.read(await canvas.screenshot());
    if (hasCartridgeColor(frame, 0)) { booted = true; break; }
    await page.waitForTimeout(100);
  }
  assert.ok(booted, 'Touch cartridge started');
  const pad = () => frame.locator('.touch-controls');
  const runtime = page.frames().find(item => item.url().endsWith('/player.html'));
  const original = page.viewportSize() || {width:412,height:839};
  for (const [width,height] of [[390,844],[844,390],[884,720],[720,884],[1180,820],[820,1180]]) {
    await page.setViewportSize({width,height});
    await runtime.waitForFunction(horizontal => document.querySelector('#game').classList.contains('touch-landscape') === horizontal,
      width > height);
    const surface = await canvas.boundingBox();
    assert.ok(surface && surface.width > 120 && surface.height > 120, 'Game area remains usable');
    assert.ok(surface.y >= 0 && surface.y + surface.height <= height + 1,
      'Game canvas fits the viewport');
    for (const button of await pad().getByRole('button').all()) {
      const bounds = await button.boundingBox();
      assert.ok(bounds && (bounds.x >= surface.x + surface.width - 1 ||
        bounds.x + bounds.width <= surface.x + 1 || bounds.y >= surface.y + surface.height - 1),
      'Touch controls do not cover the canvas at ' + width + ' × ' + height);
    }
  }
  await page.setViewportSize({width:original.height,height:original.width});
  await key.tap({trial:true});
  const bounds = await key.boundingBox();
  assert.ok(bounds, 'Dedicated A button');
  const session = await page.context().newCDPSession(page);
  await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{
    x:bounds.x+bounds.width/2, y:bounds.y+bounds.height/2
  }]});
  await page.waitForTimeout(300);
  await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  const image = PNG.sync.read(await canvas.screenshot());
  assert.ok(hasCartridgeColor(image, 2), 'Landscape touch A changed SRAM');

  // Model an iOS tab whose URL and navigation bars consume 100 CSS pixels.
  await page.evaluate(() => {
    window.qaViewport = Object.assign(new EventTarget(), {
      width: innerWidth, height: innerHeight - 100, offsetTop: 42, offsetLeft:0
    });
    // Trigger the same visualViewport event the real toolbar sends.
    Object.defineProperty(window,'visualViewport',{value:qaViewport});
    window.dispatchEvent(new Event('resize'));
  });
  const constrained = await canvas.boundingBox();
  assert.ok(constrained.y >= 42 && constrained.y + constrained.height <= original.width - 57,
    'Game fits between visible browser bars');

  const limited = await canvas.boundingBox();
  await runtime.evaluate(() => {
    window.qaPads = [{id:'Test pad',index:0,mapping:'standard',axes:[0,0],buttons:[]}];
    Object.defineProperty(navigator,'getGamepads',{value:()=>window.qaPads});
  });
  await pad().waitFor({state:'hidden'});
  assert.ok((await canvas.boundingBox()).width > limited.width, 'Controller gives the canvas the side space');
  await runtime.evaluate(() => { window.qaPads = []; });
  await pad().waitFor({state:'visible'});
  assert.ok((await canvas.boundingBox()).width <= limited.width + 1, 'Touch layout returns on disconnect');
}
module.exports.verifyTouch = verifyTouch;
