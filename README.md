# Retro Player

Retro Player is a static, browser-local cartridge library and emulator frontend. Game Boy Advance uses the EmulatorJS **4.2.3** stable release, the **gba** system identifier, and its default **mGBA** WebAssembly core. Nintendo DS uses the bundled melonDS core. The player runs single-threaded and requires no cross-origin isolation headers. [Official release](https://github.com/EmulatorJS/EmulatorJS/releases/tag/v4.2.3) · [Supported systems](https://emulatorjs.org/docs/systems/)

## Run locally

Use the directory name `retro-player`. From its root, run:

```sh
python3 -m http.server 8000 --directory ..
```

Visit `http://localhost:8000/retro-player/`. The runtime is included. To reproduce it in a clean checkout without a vendor data directory, use scripts/vendor-emulator.sh with the official archive path or let it download the release. The installer verifies the upstream archive digest. JavaScript runs directly without a bundler. HTTPS or localhost is required for SHA-256.

## Library and gameplay

Choose **Import game** or drop raw cartridges onto the page. The importer checks the extension and cartridge header, hashes the contents, and stores the original file in IndexedDB. Open Game Library to search, sort, filter, play or remove cartridges. Removing a ROM preserves its saves. Reimport the same bytes to recover the same identity.

The native player handles pause, restart, audio, controller remapping, touch controls and fullscreen. Click the game to focus input and unlock audio. Keyboard defaults are arrows, Z/X, A/S, Enter and Backspace. Settings controls starting volume, pixel filtering and fullscreen preference. Browser gesture requirements can require a second click for fullscreen.

Use the game's own save menu for battery saves. Use the emulator toolbar to import/export a battery save, or capture and restore a complete save state. See the [player guide](PLAYER.md) for the separate file actions. Browser storage belongs to the site origin and browser profile. Clearing site data, private browsing or storage eviction can remove the entire library and saves. Export important saves first. Solo ROMs, BIOS and saves remain on the device.

## Structure

| Location | Responsibility |
| --- | --- |
| index.html, css/, assets/ | Responsive shell and original handheld illustration |
| js/app.js | Navigation, library presentation, import/drop, settings and controller status |
| js/core/ | System registry, cartridge header checks and responsive display sizing |
| js/rom/ | ROM import, content identity, library lookup and removal |
| js/storage/ | IndexedDB transactions, firmware validation and preferences |
| js/player/emulator.js | Isolated player session, cancellation, document teardown and URL lifetime |
| player.html, js/player/ | Native renderer, control mapping, per-ROM save configuration and local loader |
| vendor/emulatorjs/ | Release metadata, third-party licenses and installed distribution |
| tests/, .github/workflows/ | Storage and subpath gameplay verification, Pages packaging |

## GitHub Pages

Push the project to the main branch of a repository named **retro-player**. In Settings → Pages, select **GitHub Actions**. The deployment workflow installs the pinned runtime if missing, stages the static site, and runs the Chromium gameplay check before publishing. The intended URL is `https://yaoxiangli.github.io/retro-player/`. The deployed browser runtime uses no npm packages, remote emulation service, accounts or CDN.

## Verification and troubleshooting

- Chromium loaded the application over HTTP at /retro-player/ and executed two original GBA cartridges. Tests checked framebuffer colors, keyboard input, a simulated standard gamepad, native touch controls with mobile emulation and non-silent Web Audio samples. The runner also checked library persistence, duplicate imports, BIOS validation, literal rendering of filenames, persistent settings, missing-loader recovery and mobile-width navigation.
- The SRAM test wrote a byte using GBA code. It verified native battery export/import, state capture/restore in the browser and via downloaded files, pause/resume and fullscreen. After a 30-second autosave interval, saved progress survived refresh and a new Chromium process using the same browser profile. A different cartridge with the same filename started with independent save memory.
- To repeat the acceptance suite, start the server above and run the following commands. These npm packages are only used by the test runner.

```sh
npm install --prefix /tmp/retro-qa playwright@1.58.2 pngjs@7.0.0
/tmp/retro-qa/node_modules/.bin/playwright install chromium
NODE_PATH=/tmp/retro-qa/node_modules node tests/browser.cjs
```

- A missing loader or startup timeout usually indicates an incomplete vendor install. Verify vendor/emulatorjs/data/loader.js and cores/mgba-wasm.data under the repository subpath. Use HTTP or HTTPS. Opening the HTML directly from disk can block modules and asset requests.
- For import failures, check the raw cartridge format, available storage and permission to store site data. Archives and renamed unrelated files fail validation. Keep backups in case the browser evicts storage.
- Current Chromium browsers are the automated test target. Firefox, Safari, Edge, physical controllers, mobile devices and sustained hardware frame pacing require separate qualification. Headless Chromium may deny the optional screen wake lock while gameplay continues. Fullscreen availability varies by device.

## Licensing and Nintendo DS support

EmulatorJS and melonDS use GPL-3.0. mGBA uses MPL-2.0. The installer retains the release data and upstream notices. No commercial cartridges or BIOS images are supplied. Import files you are legally entitled to use. [Vendor provenance and source links](vendor/emulatorjs/README.md)

Settings can store user-supplied NDS firmware locally. Import a raw .nds cartridge to launch the dual-screen player. Hardware compatibility, microphone and lid behavior still need testing. [Nintendo DS support and test coverage](future/NDS_IMPLEMENTATION.md)
