const assert = require('node:assert/strict');
const serialCartridge = require('./cartridge.cjs');
const {routeSignaling} = require('../watch.cjs');

async function verifyTrade(browser, url) {
  const [host,guest] = await Promise.all([browser.newPage(),browser.newPage()]);
  try {
    const trace = await routeSignaling(host,guest);
    for (const page of [host,guest]) page.on('pageerror',error=>console.error(error.message));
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
      return page.evaluate(async first => {
        const {listGames} = await import('./js/data.js');
        const [game] = await listGames();
        await new Promise((resolve,reject) => {
          const open = indexedDB.open('/data/saves',21);
          open.onupgradeneeded = () => open.result.createObjectStore('FILE_DATA').createIndex('timestamp','timestamp');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction('FILE_DATA','readwrite');
            const contents = new Uint8Array(32768);
            contents[0] = first;
            tx.objectStore('FILE_DATA').put({contents,timestamp:new Date(),mode:33206},'/data/saves/'+game.id+'.srm');
            tx.oncomplete = () => { db.close(); resolve(); };
            tx.onabort = () => { db.close(); reject(tx.error); };
          };
        });
        return game.id;
      },firstByte);
    }
    const hostGame = await prepareLibrary(host,0x42);
    const guestGame = await prepareLibrary(guest,0x73);
    await host.locator('#games .primary').click();
    await host.locator('#playMenu').click();
    await host.locator('#tradeGame').click();
    await host.locator('#linkURL').waitFor();
    const invite = await host.locator('#linkURL').inputValue();
    assert.match(new URL(invite).hash,/^#t\/[A-Za-z0-9_-]{22}~[a-f0-9]{8}$/);
    await guest.goto(invite);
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
      await page.waitForFunction(async ({id,other})=>{
        const {tradeProgress} = await import('./js/storage/trade-saves.js');
        return (await tradeProgress(id))?.bytes[1] === other;
      },{id,other});
    }
    await guest.locator('#linkLeave').click();
    for (const [page,id,other] of [[host,hostGame,0x73],[guest,guestGame,0x42]]) {
      await page.locator('#tradePanel').waitFor({state:'hidden'});
      await page.waitForFunction(async ({id,other})=>{
        const {tradeProgress,readGbaSave} = await import('./js/storage/trade-saves.js');
        return !(await tradeProgress(id)) && (await readGbaSave(id))?.[1] === other;
      },{id,other});
    }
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
