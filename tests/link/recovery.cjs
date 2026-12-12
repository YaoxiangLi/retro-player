// Exercise real browser IndexedDB, IDBFS and the shipped solo core.
const assert = require('node:assert/strict');
const cartridge = require('./cartridge.cjs');
async function verifyRecovery(page, url, scenario) {
  await page.goto(url);
  await page.locator('#romFiles').setInputFiles({name:'Recovery.gba',mimeType:'application/octet-stream',buffer:cartridge()});
  await page.locator('#games .primary').click();
  await page.locator('#speed:enabled').waitFor();
  const id = await page.evaluate(async scenario=>{
    const saves=await import('./js/storage/trade-saves.js');
    const db=await import('./js/storage/database.js');
    const [game]=await (await import('./js/data.js')).listGames();
    const manager=document.querySelector('#screen iframe').contentWindow.EJS_emulator.gameManager;
    const bytes=new Uint8Array(manager.getSaveFile());
    bytes[0]=0;
    manager.FS.writeFile(manager.getSaveFilePath(),bytes);
    manager.loadSaveFiles();
    manager.restart();
    await new Promise((ok,fail)=>manager.saveSaveFiles(error=>error?fail(error):ok()));
    bytes[0]=0x73;
    const data={sessionId:'fixture-session',player:'guest',kind:'final'};
    await saves.preserveOriginal(game.id,manager.getSaveFile(false),data);
    const record=await saves.storeTradeProgress(game.id,bytes,data);
    if (scenario==='corrupt' || scenario==='wrong-rom') {
      if (scenario==='corrupt') record.bytes[0]^=255;
      else record.romHash='0'.repeat(64);
      await db.transaction('settings','readwrite',tx=>tx.objectStore('settings').put(record,'trade-save:'+game.id));
    }
    return game.id;
  },scenario);
  if (scenario==='locked-tab') {
    const other=await page.context().newPage();
    await other.goto(url);
    // Await the entire launch handler, including any asynchronous recovery lookup.
    await other.locator('#games .primary').evaluate(button=>button.onclick());
    assert.match(await other.locator('#state').textContent(),/other tab/);
    assert.equal(await other.locator('#tradeRecovery').isHidden(),true);
    assert.equal(await other.locator('#useOriginal').evaluate(button=>button.onclick===null),true);
    await other.close();
    // The owner should still restore the pending final save on reload.
  }
  if (scenario==='legacy') {
    await page.evaluate(async id=>{
      const {tradeProgress}=await import('./js/storage/trade-saves.js');
      const {transaction}=await import('./js/storage/database.js');
      const {bytes,token}=await tradeProgress(id);
      await transaction('settings','readwrite',tx=>tx.objectStore('settings').put({bytes,token},'trade-save:'+id));
    },id);
  }
  if (scenario==='rollback') {
    const result=await page.evaluate(async id=>{
      const s=await import('./js/storage/trade-saves.js');
      const manager=document.querySelector('#screen iframe').contentWindow.EJS_emulator.gameManager;
      const checkpoint=await s.pendingCheckpoint(id);
      const save=manager.saveSaveFiles.bind(manager);
      manager.saveSaveFiles=callback=>save(()=>callback(Error('Injected sync failure')));
      let reason;
      try { await s.restoreCheckpoint(manager,id,checkpoint); }
      catch(error) { reason=error.message; }
      finally { manager.saveSaveFiles=save; }
      return [reason,(await s.pendingCheckpoint(id)).token===checkpoint.token,(await s.tradeBackup(id)).bytes[0],
        (await s.readGbaSave(id,manager.getSaveFilePath()))[0]];
    },id);
    assert.deepEqual(result,['Injected sync failure',true,0,0]);
    return;
  }
  if (scenario==='quota') await page.addInitScript(()=>{
    // Fault at the metadata transaction boundary, before any native save write.
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(value,key){
      if (String(key).startsWith('trade-backup:')) throw new DOMException('Device full','QuotaExceededError');
      return put.apply(this,arguments);
    };
  });
  await page.reload();
  if (scenario==='quota' || scenario==='corrupt' || scenario==='wrong-rom') {
    await page.locator('#tradeRecovery').waitFor();
    assert.match(await page.locator('#state').textContent(),scenario==='quota'?/storage is full/i:/identity or checksum/i);
    const result=await page.evaluate(async id=>{
      const s=await import('./js/storage/trade-saves.js');
      return [!!(await s.tradeProgress(id)),(await s.readGbaSave(id))[0]];
    },id);
    assert.deepEqual(result,[true,0]);
    if(scenario==='corrupt'){
      await page.locator('#useOriginal').click();
      await page.locator('#speed:enabled').waitFor();
      assert.equal(await page.evaluate(()=>document.querySelector('#screen iframe').contentWindow.EJS_emulator.gameManager.getSaveFile()[0]),0);
    }
    return;
  }
  await page.locator('#speed:enabled').waitFor();
  const values=await page.evaluate(async id=>{
    const s=await import('./js/storage/trade-saves.js');
    const db=await import('./js/storage/database.js');
    const manager=document.querySelector('#screen iframe').contentWindow.EJS_emulator.gameManager;
    const receipt=await db.read('settings','get','trade-imported:'+id);
    await s.restoreCheckpoint(manager,id,receipt);
    return [receipt.player,(await s.tradeBackup(id)).bytes[0],manager.getSaveFile()[0],
      (await s.readGbaSave(id))[0],!!await s.tradeProgress(id)];
  },id);
  assert.deepEqual(values,[scenario==='legacy'?'legacy':'guest',0,0x73,0x73,false]);
  const surface=page.frameLocator('#screen iframe').locator('canvas').first();
  for (let attempt=0; attempt<15; attempt++) {
    const png=(await surface.screenshot()).toString('base64');
    const green=await page.evaluate(async png=>{
      const image=new Image();
      image.src='data:image/png;base64,'+png;
      await image.decode();
      const canvas=document.createElement('canvas');
      const ctx=canvas.getContext('2d');
      ctx.drawImage(image,0,0,1,1);
      return ctx.getImageData(0,0,1,1).data[1]>180;
    },png);
    if (green) return;
  }
  assert.fail('Solo mGBA did not render the color selected by the restored SRAM byte.');
}
module.exports={verifyRecovery};
