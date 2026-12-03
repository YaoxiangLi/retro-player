import createCore from '../../vendor/mgba-link/core.mjs';

const coreDirectory = new URL('../../vendor/mgba-link/', import.meta.url);
const gbaSaveSizes = new Set([512, 8 * 1024, 32 * 1024, 64 * 1024, 128 * 1024]);

function copyIntoCore(core, bytes, operation) {
  const ptr = core._malloc(bytes.byteLength);
  if (!ptr) throw new Error('Insufficient memory for this link session.');
  try {
    core.HEAPU8.set(bytes, ptr);
    return operation(ptr, bytes.length);
  } finally {
    core._free(ptr);
  }
}

function validatePlayer(player) {
  if (player !== 0 && player !== 1) throw new RangeError('Choose player 0 or 1.');
}

// Both consoles advance on the host, so device/network timing cannot skew the bus.
// Callers retain the imported ROM and original saves. Checkpoints are new arrays.
export async function openGbaLink({rom, saves = [null, null], wasmModule}) {
  if (!(rom instanceof Uint8Array) || rom.length < 256 || rom.length > 32 * 1024 * 1024 ||
      rom[0xb2] !== 0x96) throw new Error('Select a valid GBA cartridge.');
  if (!Array.isArray(saves) || saves.length !== 2) throw new Error('Two player save slots are required.');
  for (const save of saves) {
    if (save !== null && (!(save instanceof Uint8Array) || !gbaSaveSizes.has(save.length))) {
      throw new Error('Choose a raw GBA battery save for each player.');
    }
  }
  const options = {locateFile: name => new URL(name, coreDirectory).href};
  if (wasmModule) options.instantiateWasm = (imports, ready) => ready(new WebAssembly.Instance(wasmModule, imports));
  let core = await createCore(options);
  core._mgs_init(2);
  try {
    if (copyIntoCore(core, rom, (ptr, size) => core._mgs_load_rom(ptr, size)) !== 0) {
      throw new Error('The link core could not load this cartridge.');
    }
    // The linked core allocates save RAM on the first cartridge access. Earlier
    // imports can return success without writing anything. Hold all input at
    // boot, and reject cartridges whose save storage cannot be initialized.
    if (saves.some(Boolean)) {
      for (let frame = 0; frame < 180; frame++) {
        if (saves.every((save, player) => !save || core._mgs_export_save(player) === save.length)) break;
        core._mgs_run_frame();
      }
    }
    saves.forEach((save, player) => {
      if (save && copyIntoCore(core, save, (ptr, size) => core._mgs_import_save(player, ptr, size)) !== 0) {
        throw new Error('The link core could not restore player ' + (player + 1) + '’s save.');
      }
      if (save) {
        const length = core._mgs_export_save(player);
        const start = core._mgs_save_ptr();
        if (length !== save.length || !save.every((byte, i) => core.HEAPU8[start + i] === byte)) {
          throw new Error('The link core could not verify the imported battery save.');
        }
      }
    });
  } catch (error) {
    core._mgs_quit();
    throw error;
  }

  return {
    step() { core._mgs_run_frame(); },
    setKeys(player, mask) {
      validatePlayer(player);
      if (!Number.isInteger(mask) || mask < 0 || mask > 1023) throw new RangeError('Invalid GBA key mask.');
      core._mgs_set_keys(player, mask);
    },
    pixels(player) {
      validatePlayer(player);
      return new Uint8ClampedArray(core.HEAPU8.buffer, core._mgs_get_video(player), 240 * 160 * 4);
    },
    audio(player) {
      validatePlayer(player);
      core._mgs_set_audio_source(player + 1);
      const start = core._mgs_get_audio() / 2;
      const length = core._mgs_audio_frames() * 2;
      return {samples: core.HEAP16.slice(start, start + length), rate: core._mgs_get_audio_rate()};
    },
    checkpoint(player) {
      validatePlayer(player);
      const length = core._mgs_export_save(player);
      if (!length) throw new Error('This cartridge has no battery save yet.');
      const ptr = core._mgs_save_ptr();
      return core.HEAPU8.slice(ptr, ptr + length);
    },
    close() {
      if (core) core._mgs_quit();
      core = null;
    }
  };
}
