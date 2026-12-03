// Qualification adapter for the Pilas melonDS WASM ABI. The caller supplies the
// pinned factory and its assets. Two independent modules isolate core globals.
export async function openDsLink({createCore, options, rom, saves = [null,null]}) {
  if (!(rom instanceof Uint8Array) || rom.length < 512 || saves.length !== 2) throw Error('Invalid DS session.');
  const players = [];
  const withBytes = (module, bytes, use) => {
    if (!bytes?.length) return use(0);
    const ptr = module._malloc(bytes.length);
    if (!ptr) throw Error('Insufficient memory for the DS session.');
    try { module.HEAPU8.set(bytes, ptr); return use(ptr); } finally { module._free(ptr); }
  };
  const close = () => {
    for (const {module, id} of players.splice(0)) module._pilas_destroy(id);
  };
  try {
    for (const save of saves) {
      const module = await createCore({...options});
      const id = module._pilas_create(48000);
      if (!id) throw Error('Could not create a DS console.');
      players.push({module,id});
      module._pilas_set_direct_boot(id,1);
      module._pilas_set_console_mode(id,0,0);
      const name = new TextEncoder().encode('game.nds\0');
      const ok = withBytes(module,rom,r => withBytes(module,save,s => withBytes(module,name,n =>
        module._pilas_load_rom(id,r,rom.length,s,save?.length || 0,n))));
      if (!ok) throw Error('DS cartridge startup failed.');
      module._pilas_set_wifi_bridge_enabled(id,1);
    }
  } catch (error) { close(); throw error; }
  let packets = 0;
  function forward({module:m,id}, target) {
    while (m._pilas_wifi_tx_pending(id)) {
      const length = m._pilas_wifi_tx_len(id), start = m._pilas_wifi_tx_ptr(id);
      const payload = m.HEAPU8.subarray(start,start + length);
      withBytes(target.module,payload,ptr => target.module._pilas_push_wifi_rx(target.id,
        m._pilas_wifi_tx_type(id),ptr,length,m._pilas_wifi_tx_timestamp_low(id),
        m._pilas_wifi_tx_timestamp_high(id),m._pilas_wifi_tx_aid(id)));
      m._pilas_wifi_tx_drop(id);
      packets++;
    }
  }
  return {
    step() {
      for (const [i,player] of players.entries()) {
        player.module._pilas_run_frame(player.id);
        forward(player,players[1-i]);
      }
    },
    pixels(i) {
      const {module:m,id} = players[i];
      const start = m._pilas_get_framebuffer_ptr(id);
      return m.HEAPU8.subarray(start,start+m._pilas_get_framebuffer_size(id));
    },
    setKeys(i, mask) {
      if (!Number.isInteger(mask) || mask < 0 || mask > 4095) throw RangeError('Invalid DS key mask.');
      const {module:m,id}=players[i];
      m._pilas_set_key_mask(id, 0xfff ^ mask);
    },
    touch(i, x, y, down) { const {module:m,id}=players[i]; m._pilas_set_touch(id,x,y,Number(down)); },
    checkpoint(i) {
      const {module:m,id} = players[i];
      const ptr = m._pilas_get_nds_save_ptr(id);
      return m.HEAPU8.slice(ptr,ptr+m._pilas_get_nds_save_length(id));
    },
    get packetsForwarded() {return packets;},
    close
  };
}
