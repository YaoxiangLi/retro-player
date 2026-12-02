# EmulatorJS and mGBA

The application ships its runtime in data/. To reproduce it from a checkout without the data directory, run `bash scripts/vendor-emulator.sh` from the repository root. This downloads the 289 MB EmulatorJS 4.2.3 release, checks its SHA-256, and installs the frontend, support files and the mGBA and melonDS core builds in `vendor/emulatorjs/data/`. The browser loads the installed files from the same origin as the app.

For an offline installation, download the release asset once on a connected machine, then run `bash scripts/vendor-emulator.sh /path/to/4.2.3.7z`. Extraction uses 7-Zip, bsdtar or CMake. The download uses curl. The script accepts either sha256sum or shasum for verification.

The official asset is `4.2.3.7z`. GitHub lists its SHA-256 as `07d451bc06fa3ad04ab30d9b94eb63ac34ad0babee52d60357b002bde8f3850b`. [Release assets](https://github.com/EmulatorJS/EmulatorJS/releases/expanded_assets/v4.2.3)

EmulatorJS is distributed under GPL version 3. The mGBA core uses MPL version 2.0. The adjacent COPYING files contain the license texts. [EmulatorJS source and license](https://github.com/EmulatorJS/EmulatorJS/tree/v4.2.3) · [mGBA libretro source and license](https://github.com/libretro/mgba) · [Official core build report](https://cdn.emulatorjs.org/4.2.3/data/cores/reports/mgba.json)

On 2026-12-02 Retro Player changed the upstream localhost version-check URL in src/emulator.js and emulator.min.js to the bundled version.json. The same dated frontend patch flushes browser storage after a native SRAM write and keeps the filesystem mounted through document exit. The original 4.2.3 exit handler reset the emulated machine and unmounted the save volume while writes could still be pending. A Chromium regression test watches an SRAM-backed framebuffer across refresh and a browser process restart. The runtime also flushes SRAM when the player loses focus. On browsers with Web Locks, normal game exit waits for that checkpoint before disposing the iframe. The installer reproduces these changes with Python 3. The mGBA binaries are unmodified. Other systems’ core binaries and the PSP asset pack are omitted.
