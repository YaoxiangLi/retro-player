# Nintendo DS integration plan

Nintendo DS uses the bundled melonDS core. The registry reserves the nds system and a pair of 256 × 192 screens. The following checklist tracks hardware and compatibility qualification.

1. Install the matching melonDS core from the pinned EmulatorJS distribution. Select the documented nds system and confirm the active core and single-threaded compatibility on Pages. Measure audio underruns and frame pacing on desktop and mobile hardware with legally obtained DS homebrew.
2. Settings accepts bios7.bin, bios9.bin and firmware.bin into IndexedDB. Missing-file status reflects filenames and supported sizes. Verify contents against the user's own trusted dump when diagnosing boot problems. Supply these files through the documented BIOS or external-files configuration for the selected core. Test boot with each file missing. DSi mode requires separate testing of dsi_bios7.bin, dsi_bios9.bin, dsi_firmware.bin, dsi_nand.bin and dsi_sd_card.bin as appropriate.
3. Use the core's combined video output and its screen-layout options. Expose vertical, horizontal and adjustable layouts only after verifying both screens and their aspect ratios under resizing, rotation and fullscreen. Update the containing iframe aspect ratio with the chosen layout.
4. Exercise the touch screen with mouse and touch at all four corners and center, including during simultaneous button presses. Confirm the core's pointer mapping after layout changes. Verify A/B/X/Y, shoulders, D-pad, Start and Select across keyboard and gamepad.
5. Assess microphone support with explicit browser permission and denial handling. Verify lid close/open behavior and pause/resume before exposing either feature.
6. Keep ROM hashes and save identifiers system-scoped. Exercise battery saves across browser restarts, state file round trips, slot switching and game switching. Record per-title browser, core build, BIOS configuration, audio, touch accuracy and frame pacing in a compatibility table before enabling Play.

See the official [DS integration documentation](https://emulatorjs.org/docs/systems/nintendo-ds/).
