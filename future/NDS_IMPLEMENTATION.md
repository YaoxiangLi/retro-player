# Nintendo DS support

Retro Player ships the melonDS core from EmulatorJS 4.2.3. It loads raw .nds cartridges from the browser library and starts them in DS mode. The player defaults to two vertically stacked 256 × 192 screens. Settings can import bios7.bin, bios9.bin and firmware.bin into IndexedDB. Each launch makes the imported files available in the core’s system directory.

The Pages deployment test imports an original DS homebrew program, launches both ARM executables and checks the color rendered by the main display engine. The test runs in desktop Chromium without a firmware dump. ROM and save identifiers include the system and a SHA-256 hash of the cartridge.

Physical controller mappings, stylus precision across screen layouts, microphone and lid input, DSi mode, and per-title save compatibility still need hardware testing. The automated battery-save and browser-restart tests exercise the GBA core.

[Player guide](../PLAYER.md) · [Nintendo DS integration documentation](https://emulatorjs.org/docs/systems/nintendo-ds/)
