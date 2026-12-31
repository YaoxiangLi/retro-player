export function saveName(title, extension = '.sav') {
  const clean = (title || '').replace(/[（(\[【].*$/u,'').replace(/[<>:"/\\|?*\x00-\x1f]/g,'')
    .trim().replace(/[.\s]+$/u,'');
  return (Array.from(clean || 'Game').slice(0,24).join('').trim() || 'Game') + extension;
}

export function cartridgeFiles(runtime, title, core, notify) {
  const manager = runtime.gameManager;
  const picker = document.createElement('input');
  picker.type = 'file';
  picker.accept = '.sav,.srm';
  const sync = () => new Promise((resolve,reject)=>manager.FS.syncfs(false,e=>e ? reject(e) : resolve()));
  let importing = false;
  function exportFile(bytes, extension = '.sav') {
    try {
      const save = bytes ?? manager.getSaveFile();
      if (!save?.length) throw Error('Save inside the game first.');
      const url = URL.createObjectURL(new Blob([save]));
      const link = document.createElement('a');
      link.href = url;
      link.download = saveName(title,extension);
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    } catch (error) { notify(error.message); }
  }
  async function importFile(file) {
    if (!file || importing) return;
    importing = true;
    try {
      if (!file.size || file.size > 32 * 1024 * 1024 || !/\.(sav|srm)$/i.test(file.name))
        throw Error('Choose a cartridge save (.sav or .srm).');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const previous = manager.getSaveFile()?.slice();
      const sizes = core === 'gba' ? [512,8192,32768,65536,131072] : [512,8192,32768,65536,131072,262144,524288,1048576,8388608,16777216,33554432];
      if (previous?.length ? bytes.length !== previous.length : !sizes.includes(bytes.length))
        throw Error('This save size does not match the game.');
      const path = manager.getSaveFilePath();
      if (!path.startsWith('/data/saves/')) throw Error('The save slot is unavailable.');
      manager.FS.writeFile(path,bytes);
      try {
        manager.loadSaveFiles();
        manager.restart();
        await sync();
      } catch (error) {
        if (previous) manager.FS.writeFile(path,previous);
        else manager.FS.unlink(path);
        manager.loadSaveFiles();
        manager.restart();
        await sync();
        throw error;
      }
      // A warm reset retains the previous rewind history and can leave the
      // game showing old SRAM. Reopen the cartridge after the file commits.
      if (core === 'gba' && runtime.rewindEnabled) {
        parent.dispatchEvent(new CustomEvent('retro-save-imported', {detail:window}));
      } else notify('Save imported. Continue in the game.');
    } catch (error) { notify(error.message); }
    finally { importing = false; }
  }
  picker.onchange = () => {
    const file = picker.files[0];
    picker.value = '';
    importFile(file);
  };
  return {exportFile, chooseFile() { if (!importing) picker.click(); }};
}
