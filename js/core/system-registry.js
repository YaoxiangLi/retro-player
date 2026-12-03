export const systems = [
  { id: 'gba', name: 'Game Boy Advance', status: 'available', core: 'gba', coreName: 'mGBA',
    validate: isGBA, extensions: ['.gba'], aspectRatio: 240 / 160, width: 240, height: 160 },
  { id: 'nds', name: 'Nintendo DS', status: 'available', core: 'nds', coreName: 'melonDS',
    validate: isDS, extensions: ['.nds'], aspectRatio: 256 / 384, width: 256, height: 192, screens: 2 },
];

function isGBA(header) {
  if (header.length < 192 || header[0xb2] !== 0x96) return false;
  let checksum = -0x19;
  for (let i = 0xa0; i <= 0xbc; i++) checksum -= header[i];
  return (checksum & 255) === header[0xbd];
}

function isDS(header, length) {
  if (header.length < 512) return false;
  const view = new DataView(header.buffer);
  // Both ARM executable sections must lie inside this cartridge image.
  return [0x20, 0x30].every(base => {
    const offset = view.getUint32(base, true);
    const size = view.getUint32(base + 12, true);
    return offset >= 0x200 && size > 0 && offset + size <= length;
  });
}

