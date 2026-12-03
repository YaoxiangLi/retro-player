const assert = require('node:assert/strict');
const {cartridge} = require('./player-nds.cjs');

module.exports = async function verifyLayout(page,url) {
  page.setDefaultTimeout(12000);
  await page.addInitScript(() => {
    window.testPads=[];
    navigator.getGamepads=()=>window.testPads;
    HTMLElement.prototype.requestFullscreen=()=>Promise.reject(Error('Fullscreen unavailable'));
  });
  await page.setViewportSize({width:390,height:844});
  await page.goto(url);
  await page.getByRole('link',{name:'Settings',exact:true}).click();
  await page.locator('#speedKey option[value="KeyG"]').waitFor({state:'attached'});
  assert.equal(await page.locator('#cheats').isChecked(),false);
  await page.locator('#cheats').check();
  await page.locator('#speedKey').selectOption('KeyG');
  await page.locator('#speedRatio').selectOption('4');
  await page.waitForFunction(async () => {
    const {getSettings} = await import('./js/storage/settings-manager.js');
    const settings = await getSettings();
    return settings.cheats && settings.speedKey === 'KeyG' && settings.speedRatio === 4;
  });
  await page.reload();
  await page.locator('#cheats:checked').waitFor();
  assert.equal(await page.locator('#speedKey').inputValue(),'KeyG');
  await page.getByRole('link',{name:'Game Library',exact:true}).click();
  await page.locator('#romFiles').setInputFiles({name:'Screen.nds',mimeType:'application/octet-stream',buffer:cartridge()});
  await page.locator('#games .primary').click();
  await page.locator('#speed:enabled').waitFor();
  await page.locator('#playMenu').click();
  await page.locator('#dsScreens').click();
  const preferences = page.locator('#dsScreenDialog');
  await preferences.getByLabel('Screen arrangement').selectOption('Hybrid Bottom');
  await preferences.getByLabel('Display size').fill('70');
  await preferences.getByLabel('Horizontal position').fill('100');
  await preferences.getByLabel('Vertical position').fill('0');
  const dsFrame = page.frames().find(item=>item.url().endsWith('/player.html'));
  await dsFrame.waitForFunction(() => {
    const game = EJS_emulator.game.getBoundingClientRect();
    const canvas = EJS_emulator.canvas.getBoundingClientRect();
    return EJS_emulator.gameManager.getCoreOptions().includes('melonds_screen_layout|Hybrid Bottom;') &&
      Math.abs(canvas.right - game.right) < 2 && Math.abs(canvas.top - game.top) < 2 &&
      canvas.width <= game.width * 0.71 && canvas.height <= game.height * 0.71;
  });
  await preferences.getByRole('button',{name:'Reset layout'}).click();
  await preferences.getByRole('button',{name:'Done'}).click();
  await page.locator('#playMenu').click();
  await page.locator('#expand').click();
  assert.ok(await page.locator('body.expanded').count());
  await page.setViewportSize({width:820,height:680});
  await page.waitForFunction(() => document.querySelector('#emulator').getBoundingClientRect().bottom <= innerHeight + 1);
  await page.locator('#speed').click();
  assert.equal(await page.locator('#speed').textContent(),'4×');
  await page.frameLocator('#screen iframe').locator('canvas').first().click();
  const frame = page.frames().find(item=>item.url().endsWith('/player.html'));
  assert.equal(await frame.evaluate(()=>document.pointerLockElement),null);
  await page.keyboard.press('g');
  assert.equal(await page.locator('#speed').textContent(),'1×');
  await page.keyboard.press('f');
  assert.equal(await page.locator('#speed').textContent(),'1×');
  assert.ok(await frame.evaluate(() => EJS_emulator.config.buttonOpts.cheat.visible));
  await page.evaluate(() => {
    window.testPads = [{index:3,id:'8BitDo test',mapping:'',axes:[0,0],
      buttons:Array.from({length:12},(_,i)=>({pressed:i===0,value:i===0?1:0}))}];
  });
  await page.locator('#playMenu').click();
  await page.locator('#bindSpeed').click();
  await page.locator('#pairPrompt').filter({hasText:'Press the button for fast-forward'}).waitFor();
  await page.evaluate(() => {window.testPads[0].buttons[0]={pressed:false,value:0};});
  await page.waitForTimeout(120);
  await page.evaluate(() => {window.testPads[0].buttons[6]={pressed:true,value:1};});
  await page.locator('#pairDialog').waitFor({state:'hidden'});
  for (const [index,expected] of [[3,'4×'],[4,'1×']]) {
    await frame.evaluate(index=>window.testPads=[{index,id:'8BitDo test',mapping:'',
      axes:[0,0],buttons:Array.from({length:12},()=>({pressed:false,value:0}))}],index);
    await frame.waitForFunction(()=>document.documentElement.classList.contains('physical-controller'));
    await frame.evaluate(()=>window.testPads[0].buttons[6]={pressed:true,value:1});
    await page.locator('#speed').filter({hasText:expected}).waitFor();
    await page.waitForTimeout(100);
    await frame.evaluate(()=>{window.testPads[0].buttons[6]={pressed:false,value:0};});
    await page.waitForTimeout(100);
    assert.equal(await page.locator('#speed').textContent(),expected);
    await frame.evaluate(()=>window.testPads=[]);
    await frame.waitForFunction(()=>!document.documentElement.classList.contains('physical-controller'));
  }
  await frame.evaluate(() => {
    localStorage.removeItem('retro.controller.speed.v1.' + JSON.stringify(['8BitDo test','']));
    window.testPads = [{id:'Legacy Pad',index:0,mapping:'standard',axes:[0,0],
      buttons:Array.from({length:17},()=>({pressed:false,value:0}))}];
    EJS_emulator.controls[0][27] = {value2:'LEFT_BOTTOM_SHOULDER'};
    const manager = EJS_emulator.gameManager;
    const nativeToggle = manager.toggleFastForward.bind(manager);
    window.speedChanges = [];
    manager.toggleFastForward = enabled => {
      window.speedChanges.push(enabled);
      nativeToggle(enabled);
    };
  });
  await frame.waitForFunction(() => EJS_emulator.gamepadSelection[0] === 'Legacy Pad_0' &&
    EJS_emulator.gamepad.gamepads.some(pad => pad.id === 'Legacy Pad'));
  for (const expected of ['4×','1×']) {
    await frame.evaluate(() => {
      const [pad] = window.testPads;
      window.testPads = [{...pad,buttons:pad.buttons.map((button,index) => index === 6 ? {pressed:true,value:1} : button)}];
    });
    await page.locator('#speed').filter({hasText:expected}).waitFor();
    await page.waitForTimeout(100);
    await frame.evaluate(() => {window.testPads[0].buttons[6] = {pressed:false,value:0};});
    await page.waitForTimeout(100);
    assert.equal(await page.locator('#speed').textContent(),expected);
  }
  assert.deepEqual(await frame.evaluate(() => window.speedChanges),[1,0],
    'Legacy controller release leaves the core speed unchanged');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('body.expanded').count(),0);
  await page.close();
  console.log('Verified fullscreen fallback after resize and remapped speed control after reconnect.');
};
