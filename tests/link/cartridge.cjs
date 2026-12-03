// This original cartridge repeatedly sends the first SRAM byte over the actual
// multiplayer serial registers. Each console records its peer's byte at offset 1.
module.exports = function serialCartridge() {
  const rom = Buffer.alloc(4096);
  rom.writeUInt32LE(0xea00002e); // Boot at 0xc0, past the cartridge header
  rom.write('SERIAL SAVE', 0xa0);
  rom[0xb2] = 0x96;
  let checksum = -0x19;
  for (let i = 0xa0; i < 0xbd; i++) checksum -= rom[i];
  rom[0xbd] = checksum & 255;
  const program = [
    0xe3a00301, // r0 = 0x04000000, display I/O
    0xe2801e12, // r1 = 0x04000120, multiplayer serial I/O
    0xe3a0240e, // r2 = 0x0e000000, cartridge SRAM
    0xe3a03a02, // r3 = 0x2000, multiplayer mode
    0xe3833003, // Use 256 kbit/s
    0xe3a04000, // r4 = 0
    0xe1c040b0, // Clear display forced blank
    0xe1c141b4, // Clear RCNT at +0x14 to select serial mode
    0xe3a04405, // r4 = 0x05000000, backdrop palette
    0xe1c130b8, // Store mode in SIOCNT
    0xe1d050b6, // Wait until VBlank
    0xe35500a0,
    0x3afffffc,
    0xe1c130b8, // Refresh multiplayer mode to read hardware player ID
    0xe1d160b8, // Read SIOCNT
    0xe3160034, // Master has ID zero and SI clear
    0x01d170b2, // Master reads slave word at +2
    0x11d170b0, // Slave reads master word at +0
    0xe3570000, // A solo core may return zero without a cable.
    0x135700ff, // The fixture only exchanges nonzero bytes below 255.
    0x35c27001, // Record received byte when below 255
    0xe5d25000, // Read this player's transmit byte
    0xe3150001, // Even byte: red. Odd byte: green.
    0x03a0701f,
    0x13a07ff8,
    0xe1c470b0, // Set the backdrop color
    0xe1c150ba, // Write SIOMLT_SEND
    0xe3160034,
    0x03835080, // Master sets START bit
    0x01c150b8,
    0xe1d050b6, // Wait until VBlank ends
    0xe35500a0,
    0x2afffffc,
    0xeaffffe7, // Repeat from VBlank wait
  ];
  program.forEach((word, index) => rom.writeUInt32LE(word, 0xc0 + index * 4));
  rom.write('SRAM_V113', 0x200);
  return rom;
};
