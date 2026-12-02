// Run in an isolated browser context, on the application's origin.
export async function testStorage(data) {
  function check(value, message) { if (!value) throw new Error(message); }
  async function rejected(operation) {
    try { await operation(); } catch { return; }
    throw new Error('Expected invalid file to be rejected');
  }
  const bytes = new Uint8Array(512);
  bytes[3] = 0xea;
  bytes[0xb2] = 0x96;
  bytes[0xbd] = 0x51;
  const file = new File([bytes], 'Test Cartridge.gba');
  const [a,b] = await Promise.all([data.importROM(file), data.importROM(file)]);
  check(a.hash === 'b22ed85772aa46fa3f4a205d28a3bb8fc6b84a62512f7544fafd4dd292ba21c3', 'ROM SHA-256');
  check(a.id === 'gba-' + a.hash && a.id === b.id && a.title === 'Test Cartridge', 'Content identity or title');
  check((await data.listGames()).length === 1, 'Concurrent duplicate import');
  check((await data.getROM(a.id)).size === 512, 'Stored ROM missing');
  await rejected(() => data.importROM(new File([new Uint8Array(512)], 'bad.gba')));
  await rejected(() => data.importROM(new File([bytes], 'bad.zip')));
  const renamed = await data.importROM(new File([bytes], 'Renamed.gba'));
  check(renamed.filename === a.filename, 'Duplicate import changed original metadata');
  await rejected(() => data.importROM(new File([bytes], 'bad.nds')));
  const ds = new Uint8Array(2048);
  const view = new DataView(ds.buffer);
  view.setUint32(0x20,512,true);
  view.setUint32(0x2c,64,true);
  view.setUint32(0x30,1024,true);
  view.setUint32(0x3c,64,true);
  const dualScreen = await data.importROM(new File([ds], 'Different.nds'));
  check(dualScreen.id.startsWith('nds-'), 'DS cartridge identity');
  await data.removeGame(dualScreen.id);
  bytes[511] = 1;
  const other = await data.importROM(new File([bytes], 'Different.gba'));
  await data.markPlayed(a.id);
  check((await data.listGames()).find(g => g.id === a.id).lastPlayed, 'Missing last played');
  await rejected(() => data.importBIOS(new File([bytes], 'bios7.bin')));
  await rejected(() => data.importBIOS(new File([bytes], 'unknown.bin')));
  await data.importBIOS(new File([new Uint8Array(16384)], 'bios7.bin'));
  await data.setSettings({volume: 0.23});
  await data.setSettings({pixelated: false});
  const settings = await data.getSettings();
  check(settings.volume === 0.23 && settings.pixelated === false, 'Settings update lost');
  await data.removeGame(a.id);
  check(!(await data.getROM(a.id)) && (await data.listGames())[0].id === other.id, 'Game deletion isolation');
  check((await data.listBIOS()).includes('bios7.bin'), 'BIOS lost after deletion');
}
