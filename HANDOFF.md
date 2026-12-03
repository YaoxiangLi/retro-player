# Retro Player handoff

The current reliability work covers the integrated GBA trade view, bilateral authorization, protocol v2 and verified battery-save recovery. See TRADE-PROTOCOL.md for the state transitions and PLAYER.md for the player flow.

Single-player games use the bundled EmulatorJS cores. Native GBA saves can be signed-byte arrays in the mGBA subdirectory of IDBFS. Tests should exercise a save created by a running core as well as older stored data. Keep ROMs, firmware, saves and invitation secrets out of Git.

Run npm test after installing the pinned development dependencies and browser runtimes. Rebuild offline-assets.js after modifying public assets. Pages publishes static files from the root of main. The repository has no custom deployment workflow.

Remaining device qualification includes trading on two physical phones, switching networks during finalization, and forced mobile-process termination during restore. Test these with disposable copies of saved games.

See RELIABILITY.md for the release audit and two-phone acceptance checklist.

Release qualification passed 29 browser cases plus the DOM and native WASM checks. The disconnect regression now polls the committed IndexedDB value outside the browser callback before closing the peer. This matters because an unresolved promise is truthy in some browser polling implementations. Keep the test assertion on native solo SRAM after disconnect.
