const {test,devices,expect} = require('playwright/test');
const {PNG} = require('pngjs');
const {verifyRecovery} = require('./link/recovery.cjs');
const {verifyTrade} = require('./link/lab.cjs');
const {verifyRoom} = require('./link/room.cjs');
const {verifyGame} = require('./browser.cjs');
const {verifySaves,verifyTouch} = require('./player-saves.cjs');
const {routeSignaling,verifyWatch} = require('./watch.cjs');
const {offlineColdStart} = require('./offline.cjs');
const ds = require('./player-nds.cjs');
const url='http://127.0.0.1:18498/';
process.env.TEST_URL=url;

for (const ending of ['host','guest','both','duplicate','host-crash','guest-crash','write-failure','guest-decline','consent-timeout','host-decline','guest-cancel','host-cancel']) {
  test('trade '+ending,async({browser})=>verifyTrade(browser,url,ending));
}
for (const scenario of ['refresh-replay','wrong-rom','quota','corrupt','rollback','legacy']) {
  test('checkpoint '+scenario,async({page})=>verifyRecovery(page,url,scenario));
}
test('room input and disconnect',async({browser})=>verifyRoom(browser,url));
test('solo saves',async({page})=>verifySaves(page,PNG,url));
test('DS rotation',async({page})=>ds(page,PNG,url,{rotate:true}));
test('Android Chrome touch layout',async({browser})=>{
  const context=await browser.newContext(devices['Pixel 7']);
  try { await verifyTouch(await context.newPage(),PNG,url); } finally { await context.close(); }
});
test('watch reconnect, chat and voice',async({browser,page})=>{
  const guest=await browser.newPage();
  try {
    const trace=await routeSignaling(page,guest);
    await verifyGame(page,PNG);
    await verifyWatch(page,guest,{trace});
  } finally { await guest.close(); }
});
for (const [name,verify] of [['GBA',verifyGame],['DS',ds]]) {
  test('offline '+name,async({playwright})=>offlineColdStart(playwright.chromium,PNG,
    require('node:path').resolve(__dirname,'..'),verify));
}
for (const engine of ['firefox','webkit']) test(engine+' library and DS',async({playwright})=>{
  const browser=await playwright[engine].launch({headless:engine!=='firefox' || !process.env.DISPLAY});
  try {
    const page=await browser.newPage();
    await page.goto(url);
    await expect(page.locator('#library')).toBeVisible();
    await ds(page,PNG,url,{rotate:engine==='firefox'?'viewport':true});
  } finally { await browser.close(); }
});
test('iPhone WebKit touch viewport',async({playwright})=>{
  const browser=await playwright.webkit.launch();
  try {
    const page=await browser.newPage(devices['iPhone 13']);
    await page.goto(url);
    for (const [width,height] of [[390,844],[844,390]]) {
      await page.setViewportSize({width,height});
      await expect(page.locator('#library')).toBeVisible();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    }
  } finally { await browser.close(); }
});

test('second tab cannot overwrite an active GBA game',async({page,context})=>{
  const file={name:'Locked.gba',mimeType:'application/octet-stream',buffer:require('./link/cartridge.cjs')()};
  await page.goto(url);
  await page.locator('#romFiles').setInputFiles(file);
  await page.locator('#games .primary').click();
  await page.locator('#speed:enabled').waitFor();
  const other=await context.newPage();
  await other.goto(url);
  await other.locator('#games .primary').click();
  await expect(other.locator('#state')).toContainText('other tab');
  await expect(page.locator('#speed')).toBeEnabled();
  await page.locator('#playMenu').click();
  await page.locator('#exit').click();
  await page.locator('#screen iframe').waitFor({state:'detached'});
  await other.goto(url+'#library');
  await other.locator('#games .primary').click();
  await other.locator('#speed:enabled').waitFor();
});
