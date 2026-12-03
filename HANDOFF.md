# Retro Player development handoff

Read this first when resuming work. The static site is at https://yaoxiangli.github.io/retro-player/ and the source is at https://github.com/YaoxiangLi/retro-player on main. This workspace masks .git. During this session /tmp/retro-release-cWLbat is the publishing checkout. For a new session, fetch main and compare the working files before editing or pushing. Never overwrite unpublished work.

## User decisions

Solo play stays entirely on GitHub Pages. Ship in stages: offline/mobile solo play, private watching, then two-player GBA link and DS local wireless. Use free-tier services with no surprise charges. Start with Pokémon-style trades and battles on separate saves, on the same edition and revision. Host runs both virtual machines, guest consents to sharing a temporary save and watches their own screen. User has no hosting account, physical test devices, or licensed test cartridges available for this project yet.

## Delivery checklist and acceptance criteria

1. Library-first UI with Import Game, most recent game, settings and a minimal in-game menu. Safe-area aware fullscreen, browser fallback, rotation, fold/unfold, DS stylus alignment. Add 1×/2× toggle, keyboard and remappable gamepad controls. Identify controller buttons and reconnect without losing mappings.
2. Precache the static shell, both cores and support assets on first visit. Show Ready offline only after completion. Resume interrupted caching, keep last working release through updates, preserve legacy IndexedDB and save export/import. Cold-start offline and play a previously unplayed ROM.
3. Watch by private invite, host approval, read-only game audio/video, no ROM required, revocable link, zero-charge signaling and bounded relay use. Test direct and relayed connections and background interruptions.
4. Prototype an actual two-handheld serial bus and DS radio. Isolate saves and input per machine. Check ROM hash, disconnect pause, backups and confirmed guest receipt. Before enabling either mode, complete a trade and battle and independently reload both saves. Keep evidence per title/core/browser.
5. Run Chromium, Firefox and WebKit checks; test iPhone 16e, iPad, Galaxy Fold8 folded/unfolded, a desktop and an actual 8BitDo controller. Record real hardware separately from simulation. Publish only verified features. Keep this file current at milestones, after tests, and before handoff.

## Checkpoint

Baseline 3c186f6 deployed and tested in Chromium for GBA/DS launch and GBA saves. Current work in progress: library/player UI and controllers; offline worker and install assets; private WebRTC watching; linked runtime feasibility and serial transfer tests. No new release verified yet. Physical devices, licensed game fixtures and authenticated relay account unavailable. Next: integrate modules, run local/CI acceptance, deploy tested stages, record SHA, action URL and outstanding gates here.

### Integration checkpoint

Library now opens first and offers Resume. Player has a speed toggle, keyboard shortcut, full-window fallback, private sharing menu, and per-controller button identification. Offline inventory builder, worker, manifest and device icons exist. Cold-start tests passed in separate Chromium profiles for both systems with HTTP shut down. Watch code is in js/watch and watch.html. Verify real media with tests/watch.cjs and distinguish controlled signaling from public-network results. Linked GBA prototype and original serial/save fixture exist in js/link, tests/link and vendor/mgba-link. Its save/serial assertion is under investigation. Keep linked play out of the release UI pending actual trade and battle verification. User has no free-tier account or physical fixtures yet.

Chromium passed native GBA save/export/restore and restart, DS framebuffer, and two-browser watching using test signaling with actual WebRTC video and sound. The linked GBA homebrew now proves bidirectional serial transfer and independent checkpoint restore (node tests/link/gba.mjs). The upstream import could silently discard saves before the title allocated cartridge RAM. The adapter now primes both cores and checks every imported byte. Public PeerServer testing and Firefox/WebKit verification are ongoing.

The private spectating test passed over the public PeerJS signaling endpoint after adding PeerJS media envelope fields. No paid account is configured. Two Chromium contexts on the same network verified viewer approval, video pixels, and audible game sound. Independent cellular/NAT relay testing remains outstanding. DS qualification adapter now boots two isolated Pilas melonDS instances and connects their wireless packet queues. Run node tests/link/nds.mjs /path/to/pilas-melonds using josepilas/pilas-melonds at 4aee467df214df7f2f346bcba2219dd7bfafc4b2. The original framebuffer ROM produced zero radio packets. Next radio fixture candidate is blocksds/sdk examples/dswifi/local_multiplayer. Do not ship this third-party DS binary until corresponding buildable source and licensing are established.
