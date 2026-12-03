const assert = require('node:assert/strict');
async function waitForStorage(read) {
  const deadline = Date.now()+20000;
  while (!await read()) {
    assert.ok(Date.now()<deadline,'Timed out waiting for the committed save.');
    await new Promise(resolve=>setTimeout(resolve,100));
  }
}
const serialCartridge = require('./cartridge.cjs');
const {routeSignaling} = require('../watch.cjs');

async function verifyTrade(browser, url, ending='guest') {
  const [host,guest] = await Promise.all([browser.newPage(),browser.newPage()]);
  try {
    const trace = await routeSignaling(host,guest);
    const errors=[];
    for (const page of [host,guest]) {
      page.on('pageerror',error=>{
        if (error.message !== 'Wake Lock permission request denied') errors.push(error.message);
      });
    }
    if (ending==='duplicate') await guest.addInitScript(()=>{
      const send=RTCDataChannel.prototype.send;
      RTCDataChannel.prototype.send=function(data){
        if (typeof data==='string' && JSON.parse(data).type==='finish') send.call(this,data);
        return send.call(this,data);
      };
    });
    // Lose one offer and one answer while letting each browser use native WebRTC.
    for (const [page,packet] of [[host,'ANSWER'],[guest,'OFFER']]) {
      await page.addInitScript(type => {
        const send = WebSocket.prototype.send;
        let dropped = false;
        WebSocket.prototype.send = function(data) {
          if (!dropped && JSON.parse(data).type === type) { dropped = true; return; }
          return send.call(this, data);
        };
      },packet);
    }
    async function prepareLibrary(page, firstByte) {
      await page.goto(url);
      await page.locator('#romFiles').setInputFiles({name:'Separate saves.gba',mimeType:'application/octet-stream',buffer:serialCartridge()});
      await page.locator('#games .primary').waitFor();
      await page.locator('#games .primary').click();
      await page.locator('#speed:enabled').waitFor();
      const id=await page.evaluate(async first=>{
        const [game]=await (await import('./js/data.js')).listGames();
        const manager=document.querySelector('#screen iframe').contentWindow.EJS_emulator.gameManager;
        const contents=new Uint8Array(32768);
        contents[0]=first;
        manager.FS.writeFile(manager.getSaveFilePath(),contents);
        manager.loadSaveFiles();
        manager.restart();
        await new Promise((ok,fail)=>manager.saveSaveFiles(error=>error?fail(error):ok()));
        return game.id;
      },firstByte);
      await page.locator('#playMenu').click();
      await page.locator('#exit').click();
      await page.locator('#screen iframe').waitFor({state:'detached'});
      return id;
    }
    const hostGame = await prepareLibrary(host,0x42);
    const guestGame = await prepareLibrary(guest,0x73);
    await host.locator('#games .primary').click();
    await host.locator('#playMenu').click();
    await host.locator('#tradeGame').click();
    await host.locator('#linkURL').waitFor();
    const invite = await host.locator('#linkURL').inputValue();
    assert.match(new URL(invite).hash,/^#t\/[A-Za-z0-9_-]{22}~[a-f0-9]{8}$/);
    if (ending==='consent-timeout') await guest.clock.install();
    await guest.goto(invite);
    await guest.locator('#linkAllow').waitFor();
    assert.equal(await host.locator('#linkAllow').isVisible(),false);
    if (ending==='guest-decline' || ending==='consent-timeout') {
      if (ending==='consent-timeout') await guest.clock.fastForward(300001);
      else await guest.locator('#linkDeny').click();
      await guest.locator('#library').waitFor();
      assert.equal(await host.locator('#display').isVisible(),false);
      assert.deepEqual(trace,[]);
      return;
    }
    await guest.locator('#linkAllow').click();
    await host.locator('#linkAllow').waitFor();
    assert.equal(await host.locator('#display').isVisible(),false);
    if (ending==='host-decline' || ending==='guest-cancel' || ending==='host-cancel') {
      if (ending==='host-decline') await host.locator('#linkDeny').click();
      else await (ending==='guest-cancel'?guest:host).locator('#linkLeave').click();
      await guest.locator('#library').waitFor();
      await host.locator('#linkConsent').waitFor({state:'hidden'});
      assert.equal(await host.locator('#display').isVisible(),false);
      return;
    }
    await host.locator('#linkAllow').click();
    try { await host.locator('#display').waitFor({timeout:25000}); }
    catch (error) { throw Error('Link signaling: '+JSON.stringify(trace), {cause:error}); }
    await host.bringToFront();
    for (const [page,selector,order] of [[host,'#display',[0,1]],[guest,'#viewer',[1,0]]]) {
      await page.locator('#screenLabels').waitFor();
      await page.waitForFunction(({selector,order}) => {
        const surface = document.querySelector(selector);
        if (surface instanceof HTMLVideoElement && (surface.videoWidth !== 480 || !surface.videoHeight)) return false;
        const copy = document.createElement('canvas');
        copy.width = 480;
        copy.height = 160;
        const ctx = copy.getContext('2d');
        ctx.drawImage(surface,0,0);
        return order.every((color,index) => {
          const pixel = ctx.getImageData(120+index*240,80,1,1).data;
          return pixel[color] > 170 && pixel[1-color] < 70;
        });
      },{selector,order},{timeout:15000});
      await page.setViewportSize({width:390,height:844});
      assert.ok(await page.locator('#tradeStage').evaluate(stage => stage.getBoundingClientRect().right <= innerWidth));
    }
    for (const [page,id,other] of [[host,hostGame,0x73],[guest,guestGame,0x42]]) {
      await waitForStorage(()=>page.evaluate(async ({id,other})=>{
        const {tradeProgress} = await import('./js/storage/trade-saves.js');
        return (await tradeProgress(id))?.bytes[1] === other;
      },{id,other}));
    }
    await guest.locator('#linkPause').click();
    await host.locator('#linkPause').filter({hasText:'Resume'}).waitFor();
    await host.locator('#linkPause').click();
    await guest.locator('#linkPause').filter({hasText:'Pause'}).waitFor();
    if (ending==='host-crash' || ending==='guest-crash') {
      const hostLost=ending==='host-crash';
      await (hostLost?host:guest).close();
      const survivor=hostLost?guest:host;
      await survivor.locator('#tradePanel').waitFor({state:'hidden',timeout:30000});
      await survivor.locator('#speed:enabled').waitFor();
      const restored=await survivor.evaluate(async id=>{
        const {read}=await import('./js/storage/database.js');
        const manager=document.querySelector('#screen iframe').contentWindow.EJS_emulator.gameManager;
        return [(await read('settings','get','trade-imported:'+id))?.bytes[1],manager.getSaveFile(false)?.[1],manager.getSaveFile()?.[1]];
      },hostLost?guestGame:hostGame);
      assert.deepEqual(restored,Array(3).fill(hostLost?0x42:0x73));
      return;
    }
    if (ending==='write-failure') {
      await host.evaluate(()=>{
        const put=IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put=function(record,key){
          if(record?.kind==='final') throw new DOMException('Device full','QuotaExceededError');
          return put.apply(this,arguments);
        };
      });
      await guest.locator('#linkLeave').click();
      await host.locator('#linkStatus').filter({hasText:'storage is full'}).waitFor();
      assert.equal(await guest.locator('#tradePanel').isVisible(),true);
      assert.equal(await guest.locator('#linkLeave').isDisabled(),true);
      return;
    }
    if (ending==='both') await Promise.all([host,guest].map(p=>p.locator('#linkLeave').click()));
    else await (ending==='host'?host:guest).locator('#linkLeave').click();
    for (const [page,id,other] of [[host,hostGame,0x73],[guest,guestGame,0x42]]) {
      await page.locator('#tradePanel').waitFor({state:'hidden'});
      await waitForStorage(()=>page.evaluate(async ({id,other})=>{
        const {tradeProgress,readGbaSave} = await import('./js/storage/trade-saves.js');
        return !(await tradeProgress(id)) && (await readGbaSave(id))?.[1] === other;
      },{id,other}));
    }
    assert.deepEqual(errors,[]);
  } finally { await Promise.all([host.close(),guest.close()]); }
}
module.exports = {verifyTrade};
if (require.main === module) (async () => {
  const browser = await require('playwright').chromium.launch();
  try {
    const url = process.env.TEST_URL || 'http://localhost:8000/retro-player/';
    await verifyTrade(browser,url);
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
