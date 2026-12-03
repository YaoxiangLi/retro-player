const assert = require('node:assert/strict');
const {cartridge} = require('./player-nds.cjs');

module.exports = async function verifyLayout(page,url) {
  await page.addInitScript(() => {
    window.testPads=[];
    navigator.getGamepads=()=>window.testPads;
    HTMLElement.prototype.requestFullscreen=()=>Promise.reject(Error('Fullscreen unavailable'));
  });
  await page.setViewportSize({width:390,height:844});
  await page.goto(url);
  await page.locator('#romFiles').setInputFiles({name:'Screen.nds',mimeType:'application/octet-stream',buffer:cartridge()});
  await page.locator('#games .primary').click();
  await page.locator('#speed:enabled').waitFor();
  await page.locator('#playMenu').click();
  await page.locator('#expand').click();
  assert.ok(await page.locator('body.expanded').count());
  await page.setViewportSize({width:820,height:680});
  assert.ok(await page.evaluate(() => document.querySelector('#emulator').getBoundingClientRect().bottom <= innerHeight));
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('body.expanded').count(),0);
  const frame=page.frames().find(item=>item.url().endsWith('/player.html'));
  await page.evaluate(() => localStorage.setItem('retro.controller.v1.' + JSON.stringify(['8BitDo test','','nds']),
    JSON.stringify({27:'button6'})));
  for (const [index,expected] of [[3,'2×'],[4,'1×']]) {
    await frame.evaluate(index=>window.testPads=[{index,id:'8BitDo test',mapping:'',
      axes:[0,0],buttons:Array.from({length:12},()=>({pressed:false,value:0}))}],index);
    await frame.waitForFunction(()=>document.documentElement.classList.contains('physical-controller'));
    await frame.evaluate(()=>window.testPads[0].buttons[6]={pressed:true,value:1});
    await page.locator('#speed').filter({hasText:expected}).waitFor();
    await frame.evaluate(()=>window.testPads=[]);
    await frame.waitForFunction(()=>!document.documentElement.classList.contains('physical-controller'));
  }
  await page.close();
  console.log('Verified fullscreen fallback after resize and remapped speed control after reconnect.');
};
