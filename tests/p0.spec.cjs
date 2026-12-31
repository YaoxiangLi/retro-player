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

for (const ending of ['input-controller','guest-restore-failure','input-blur','input-hidden','input-leave','input-disconnect','host','guest','both','duplicate','host-crash','guest-crash','write-failure','guest-decline','consent-timeout','host-decline','guest-cancel','host-cancel']) {
  test('trade '+ending,async({browser})=>verifyTrade(browser,url,ending));
}
for (const scenario of ['refresh-replay','wrong-rom','quota','corrupt','rollback','legacy','locked-tab']) {
  test('checkpoint '+scenario,async({page})=>verifyRecovery(page,url,scenario));
}
test('room input and disconnect',async({browser})=>verifyRoom(browser,url));
test('solo saves',async({page})=>verifySaves(page,PNG,url));
for (const system of ['gba','nds']) test(system+' reset shortcut',async({page})=>{
  await page.goto(url+'#settings');
  const field=page.locator('#resetKey');
  await page.waitForFunction(()=>!!document.querySelector('#resetKey').onchange);
  await expect(field).toHaveValue('Shift+KeyR');
  const code=system==='gba'?'Shift+KeyR':'KeyR';
  if (system==='nds') await field.selectOption(code);
  await page.goto(url+'#library');
  await page.locator('#romFiles').setInputFiles({
    name:'Reset.'+system,mimeType:'application/octet-stream',
    buffer:system==='gba'?require('./link/cartridge.cjs')():ds.cartridge()
  });
  await page.locator('#games button.primary').click();
  await page.locator('#speed:enabled').waitFor();
  const frame=page.frames().find(f=>f.url().endsWith('/player.html'));
  await frame.evaluate(()=>{
    const manager=EJS_emulator.gameManager;
    const restart=manager.restart.bind(manager);
    window.resets=0;
    manager.restart=()=>{window.resets++;restart();};
  });
  const canvas=frame.locator('canvas').first();
  const shortcut=system==='gba'?'Shift+r':'r';
  await canvas.click();
  await page.keyboard.press(system==='gba'?'r':'Shift+r');
  expect(await frame.evaluate(()=>window.resets)).toBe(0);
  await page.keyboard.press(shortcut);
  expect(await frame.evaluate(()=>window.resets)).toBe(1);
  await page.locator('#playMenu').focus();
  if (system==='gba') await page.keyboard.down('Shift');
  await page.keyboard.down('r');
  await page.keyboard.down('r');
  await page.keyboard.up('r');
  if (system==='gba') await page.keyboard.up('Shift');
  expect(await frame.evaluate(()=>window.resets)).toBe(2);
  await page.locator('#playMenu').click();
  await page.keyboard.press(shortcut);
  expect(await frame.evaluate(()=>window.resets)).toBe(2);
});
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
  const browser=await playwright[engine].launch({args:[],headless:engine!=='firefox' || !process.env.DISPLAY});
  try {
    const page=await browser.newPage();
    await page.goto(url);
    await expect(page.locator('#library')).toBeVisible();
    await ds(page,PNG,url,{rotate:engine==='firefox'?'viewport':true});
  } finally { await browser.close(); }
});
test('iPhone WebKit touch viewport',async({playwright})=>{
  const browser=await playwright.webkit.launch({args:[]});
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

for (const system of ['GBA','NDS']) test('second tab cannot overwrite an active '+system+' game',async({page,context})=>{
  const file={name:'Locked.'+system.toLowerCase(),mimeType:'application/octet-stream',buffer:system==='GBA'?require('./link/cartridge.cjs')():ds.cartridge()};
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

test('host recovery export and guest restore preserve both solo saves',async({browser})=>{
  const host=await browser.newPage(),guest=await browser.newPage();
  try {
    const file={name:'Trade.gba',mimeType:'application/octet-stream',buffer:require('./link/cartridge.cjs')()};
    for (const page of [host,guest]) {
      await page.goto(url);
      await page.locator('#romFiles').setInputFiles(file);
      await page.locator('#games .primary').waitFor();
    }
    const id=await host.evaluate(async()=>{
      const {checkpointRecord}=await import('./js/storage/trade-saves.js');
      const {listGames}=await import('./js/data.js');
      const {storeLinkSave}=await import('./js/storage/guest-copies.js');
      const [game]=await listGames();
      const bytes=new Uint8Array(32768);
      bytes[0]=0x73;
      const record=await checkpointRecord(game.id,bytes,{player:'guest',sessionId:'test-session',kind:'checkpoint'});
      await storeLinkSave([record.sessionId,game.id,'guest',record.kind],record);
      return game.id;
    });
    await host.reload();
    await host.goto(url+'#settings');
    await host.locator('#guestRecovery summary').click();
    const download=()=>Promise.all([host.waitForEvent('download'),host.getByRole('button',{name:'Export',exact:true}).click()]).then(async([d])=>require('node:fs/promises').readFile(await d.path()));
    const exported=await download();
    expect(await download()).toEqual(exported);
    const original=JSON.parse(exported);
    const invalid=await guest.evaluate(async({original,id})=>{
      const {importGuestCopy}=await import('./js/storage/guest-copies.js');
      const {getROM}=await import('./js/data.js');
      const {tradeProgress}=await import('./js/storage/trade-saves.js');
      const rom=await getROM(id);
      const failures=[];
      for(const patch of [{romHash:'0'.repeat(64)},{checksum:'0'.repeat(64)}]){
        try {await importGuestCopy(new Blob([JSON.stringify({...original,...patch})]),rom);}
        catch(error){failures.push(error.message);}
      }
      return [failures.length,Boolean(await tradeProgress(id))];
    },{original,id});
    expect(invalid).toEqual([2,false]);
    await guest.goto(url+'#settings');
    await guest.locator('#guestRecovery summary').click();
    await expect(guest.locator('#guestRecoveryGame')).toHaveValue(id);
    guest.once('dialog',dialog=>dialog.accept());
    await guest.locator('#guestRecoveryFile').setInputFiles({name:'test.retrotrade',mimeType:'application/json',buffer:exported});
    await expect(guest.locator('#guestRecoveryStatus')).toContainText('Ready to restore');
    await guest.goto(url+'#library');
    await guest.locator('#games .primary').click();
    await guest.locator('#speed:enabled').waitFor();
    expect(await guest.evaluate(()=>document.querySelector('#screen iframe').contentWindow.EJS_emulator.gameManager.getSaveFile(false)[0])).toBe(0x73);
    const replay=await guest.evaluate(async({original,id})=>{
      const {importGuestCopy}=await import('./js/storage/guest-copies.js');
      const {getROM}=await import('./js/data.js');
      const {tradeProgress}=await import('./js/storage/trade-saves.js');
      const manager=document.querySelector('#screen iframe').contentWindow.EJS_emulator.gameManager;
      const newer=new Uint8Array(manager.getSaveFile(false));
      newer[0]=0x61;
      manager.FS.writeFile(manager.getSaveFilePath(),newer);
      manager.loadSaveFiles();
      manager.restart();
      await new Promise((ok,fail)=>manager.saveSaveFiles(error=>error?fail(error):ok()));
      const secondCopy=new Blob([JSON.stringify({...original,token:crypto.randomUUID()})]);
      const queued=await importGuestCopy(secondCopy,await getROM(id));
      return [queued,Boolean(await tradeProgress(id)),manager.getSaveFile(false)[0]];
    },{original,id});
    expect(replay).toEqual([false,false,0x61]);
    const remaining=await host.evaluate(async(id)=>{
      const s=await import('./js/storage/guest-copies.js');
      const [copy]=await s.listGuestCopies();
      await s.deleteGuestCopy(copy);
      await s.deleteGuestCopy(copy);
      const {tradeProgress}=await import('./js/storage/trade-saves.js');
      return [(await s.listGuestCopies()).length,Boolean(await tradeProgress(id))];
    },id);
    expect(remaining).toEqual([0,false]);
  } finally {await Promise.all([host.close(),guest.close()]);}
});

async function verifyLargeCartridge(page) {
  await page.goto(url);
  const id=await page.evaluate(async()=>{
    const {importROM}=await import('./js/rom/rom-manager.js');
    const first=new Uint8Array(1024*1024);
    const view=new DataView(first.buffer);
    for (const base of [0x20,0x30]) {
      view.setUint32(base,0x8000,true);
      view.setUint32(base+12,4,true);
    }
    const chunk=new Blob([new Uint8Array(first.length)]);
    const cartridge=new File([first,...Array(127).fill(chunk)],'Large.nds');
    return (await importROM(cartridge)).id;
  });
  await page.reload();
  await expect(page.locator('#games h3')).toHaveText('Large');
  const restored=await page.evaluate(async id=>{
    const {getROM}=await import('./js/rom/rom-manager.js');
    const {digest}=await import('./js/storage/trade-saves.js');
    const rom=await getROM(id);
    return [rom.size,'nds-'+await digest(await rom.arrayBuffer())];
  },id);
  expect(restored).toEqual([128*1024*1024,id]);
  const removed=await page.evaluate(async id=>{
    const {removeGame,getROM}=await import('./js/rom/rom-manager.js');
    const {read}=await import('./js/storage/database.js');
    await removeGame(id);
    return [await getROM(id),await read('roms','count',IDBKeyRange.bound([id,0],[id,Infinity]))];
  },id);
  expect(removed).toEqual([undefined,0]);
}
for (const engine of ['chromium','firefox','webkit']) {
  test(engine+' 128 MiB DS cartridge imports and reopens from IndexedDB',async({playwright})=>{
    const browser=await playwright[engine].launch({args:[],headless:engine!=='firefox' || !process.env.DISPLAY});
    try { await verifyLargeCartridge(await browser.newPage()); } finally { await browser.close(); }
  });
}

test('removing a filtered game leaves the last cartridge visible',async({page})=>{
  await page.goto(url);
  await page.locator('#romFiles').setInputFiles([
    {name:'First.gba',mimeType:'application/octet-stream',buffer:require('./link/cartridge.cjs')()},
    {name:'Second.nds',mimeType:'application/octet-stream',buffer:ds.cartridge()}
  ]);
  await page.locator('#search').fill('First');
  await page.locator('#systemFilter').selectOption('gba');
  await expect(page.locator('#games h3')).toHaveText('First');
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Remove',exact:true}).click();
  await expect(page.locator('#games h3')).toHaveText('Second');
  await expect(page.locator('.filters')).toBeHidden();
});

test('a ROM stored as a legacy ArrayBuffer stays playable',async({page})=>{
  await page.goto(url);
  await page.locator('#romFiles').setInputFiles({name:'Legacy.gba',mimeType:'application/octet-stream',buffer:require('./link/cartridge.cjs')()});
  await page.locator('#games .primary').waitFor();
  await page.evaluate(async()=>{
    const {listGames,getROM}=await import('./js/rom/rom-manager.js');
    const {transaction}=await import('./js/storage/database.js');
    const [game]=await listGames();
    const bytes=await (await getROM(game.id)).arrayBuffer();
    await transaction('roms','readwrite',tx=>tx.objectStore('roms').put(bytes,game.id));
  });
  await page.reload();
  await page.locator('#games .primary').click();
  await page.locator('#speed:enabled').waitFor();
});

test('Chinese and English persist across offline reload, games and Watch',async({page,context})=>{
  await page.goto(url+'#settings');
  const field=page.locator('#language');
  await expect(field).toHaveValue('en');
  await expect(page.locator('#offlineStatus')).toHaveText('Ready offline',{timeout:120000});
  await field.selectOption('zh-CN');
  await expect(page.locator('html')).toHaveAttribute('lang','zh-CN');
  await expect(page.locator('#settings h1')).toHaveText('设置');
  await expect(page.locator('#offlineStatus')).toHaveText('可离线游玩',{timeout:120000});
  await page.evaluate(()=>navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await expect(field).toHaveValue('zh-CN');
  // Trade still needs a peer, but losing internet must not prevent loading its core.
  await page.evaluate(async()=>{
    await import('./js/link/trade.js');
    const response=await fetch('./vendor/mgba-link/mgba-splitscreen-web.wasm');
    await WebAssembly.compile(await response.arrayBuffer());
  });
  await page.getByRole('link',{name:'游戏库'}).click();
  await expect(page.getByText('添加你的第一款游戏')).toBeVisible();
  await page.locator('#romFiles').setInputFiles({name:'Settings.gba',mimeType:'application/octet-stream',buffer:require('./link/cartridge.cjs')()});
  await expect(page.locator('#games h3')).toHaveText('Settings');
  await page.getByRole('button',{name:'▶ 开始游戏'}).click();
  await page.locator('#speed:enabled').waitFor();
  await expect(page.frameLocator('#screen iframe').locator('html')).toHaveAttribute('lang','zh-CN');
  await page.getByRole('button',{name:'菜单',exact:true}).click();
  await expect(page.getByRole('button',{name:'与好友交换'})).toBeVisible();
  await page.getByRole('button',{name:'退出游戏'}).click();
  await page.goto(url+'watch.html');
  await expect(page.getByRole('heading',{name:'观看好友'})).toBeVisible();
  await expect(page.locator('#status')).toContainText('好友');
  await page.getByRole('link',{name:'返回游戏库'}).click();
  await page.getByRole('link',{name:'设置'}).click();
  await field.selectOption('en');
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await expect(page.locator('#settings h1')).toHaveText('Settings');
});

test('Watch keeps relay edits during a failed connection',async({page})=>{
  const attempts=[];
  await page.routeWebSocket('wss://0.peerjs.com/**',socket=>{
    attempts.push(new URL(socket.url()).searchParams.get('id'));
    return socket.close({code:1008});
  });
  await page.goto(url+'watch.html#AAAAAAAAAAAAAAAAAAAAAA');
  await page.locator('#join').waitFor();
  expect(attempts).toHaveLength(3);
  expect(new Set(attempts).size).toBe(1);
  await page.locator('#viewerNetwork summary').click();
  const relay=page.locator('input[name=relay]');
  await relay.fill('turn:example.org:3478');
  await page.waitForTimeout(5500);
  await expect(relay).toHaveValue('turn:example.org:3478');
  await expect(page.locator('#join')).toBeVisible();
  await page.locator('#fallback').click();
  await expect(page.locator('#join')).toHaveText('Create request code');
  expect(new URL(page.url()).hash).toBe('#AAAAAAAAAAAAAAAAAAAAAA');
  await page.locator('#join').click();
  await expect(page.locator('#requestCode')).toBeVisible({timeout:12000});
});

test('phone settings fit and open recovery follows library changes',async({page})=>{
  await page.goto(url+'#settings');
  await page.locator('#guestRecovery summary').click();
  await page.locator('#networkSettings summary').click();
  await expect(page.locator('#guestRecoveryFile')).toBeDisabled();
  for (const width of [320,375,390,768,1024]) {
    await page.setViewportSize({width,height:720});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await page.goto(url+'#library');
  await page.locator('#romFiles').setInputFiles({
    name:'Adventure.gba',mimeType:'application/octet-stream',buffer:require('./link/cartridge.cjs')()
  });
  await expect(page.locator('#games h3')).toHaveText('Adventure');
  await page.goto(url+'#settings');
  await expect(page.locator('#guestRecoveryGame option')).toHaveText('Adventure');
  await expect(page.locator('#guestRecoveryFile')).toBeEnabled();
});

test('landscape menu stays accessible and file drops cannot interrupt play',async({page})=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.setViewportSize({width:667,height:320});
  await page.goto(url);
  await page.locator('#romFiles').setInputFiles({
    name:'Journey.gba',mimeType:'application/octet-stream',buffer:require('./link/cartridge.cjs')()
  });
  await page.locator('#games .primary').click();
  await page.locator('#speed:enabled').waitFor();
  const menu=page.locator('#playMenu');
  await menu.click();
  await expect(page.locator('#exit')).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(page.locator('#playActions')).toBeHidden();
  await expect(menu).toBeFocused();
  function dropFile() {
    const dataTransfer=new DataTransfer();
    dataTransfer.items.add(new File(['bad'],'accidental.gba'));
    return document.dispatchEvent(new DragEvent('drop',{dataTransfer,cancelable:true,bubbles:true}));
  }
  const frame=page.frameLocator('#screen iframe');
  expect(await frame.locator('body').evaluate(dropFile)).toBe(false);
  expect(await page.evaluate(dropFile)).toBe(false);
  await expect(page.locator('#notice')).toContainText('Return to the library');
  await expect(page.locator('#speed')).toBeEnabled();
  expect(errors).toEqual([]);
});
