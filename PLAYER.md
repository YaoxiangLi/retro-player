# Playing a cartridge

Choose **Import ROM** and select a raw .gba or .nds file. Open **Game Library** and select **Play**.

## Offline play, controllers and sharing

Wait for **Ready offline** in the library on your first visit. On an iPhone or iPad, choose **Add to Home Screen** from the Share menu and let the installed app finish its own offline setup. Games and saves are stored in the browser profile. Export your saves before clearing site data or moving between browser and Home Screen profiles.

Use **1× / 2×** or press **F** to toggle fast-forward. For a Bluetooth or USB controller, press a button to activate it. If buttons are out of order, open **Menu → Identify buttons** and follow the prompts. The last step can assign fast-forward. Choose **Fullscreen** in the same menu for an expanded view.

While a game is running, choose **Menu → Invite to watch** and send the private link to a friend. Match their viewer code before approving them. Open the same menu to stop sharing. Watching needs an internet connection and a browser with game capture support. Invitations use PeerJS public signaling and its free relay when available. Each invite supports one viewer.

## Nintendo DS

The player boots DS cartridges directly with melonDS. Import your own bios7.bin, bios9.bin and firmware.bin under **Settings → Nintendo DS firmware** for games that need them. The default layout stacks the two screens. Use the mouse or touch the lower screen for stylus input. The emulator toolbar provides **Control Settings** for buttons and **Backend Core Options** for screen layout and touch mode.

## Game Boy Advance

Import a raw `.gba` file, then select Play. On a touchscreen, tap Start Game in the player to activate its touch controls. Click or tap the game screen to give it keyboard focus and enable audio. Move the pointer over the player or use the on-screen menu button to reveal the EmulatorJS toolbar.

| GBA input | Default keyboard | Standard gamepad |
| --- | --- | --- |
| D-pad | Arrow keys | D-pad |
| A | Z | First face button |
| B | X | Second face button |
| L / R | A / S | Left / right shoulder |
| Start | Enter | Start |
| Select | Backspace | Select / Back |

Open **Control Settings** on the native toolbar to see or remap the bindings for Player 1. With a connected controller, press a button while the page has focus and select the controller in Control Settings if needed. On mobile, the GBA touch overlay provides a D-pad, A/B, shoulder buttons, Start, and Select. Touchscreen devices can toggle the overlay under **Settings → Virtual Gamepad**. Fullscreen is available on the toolbar when the browser supports it. Browser gesture rules can require pressing that button even with fullscreen enabled in playback preferences. [EmulatorJS 4.2.3 control implementation](https://github.com/EmulatorJS/EmulatorJS/blob/v4.2.3/data/src/emulator.js)

## Saving and resuming

- **Cartridge saves** use each game's own save menu. EmulatorJS writes supported cartridge save memory to this site's IndexedDB. Choose **Export Save File** on the toolbar to download a battery save. To restore one, open the matching cartridge and choose **Import Save File**. The initial system save interval is 30 seconds. Use **Exit game** when finished so the player can run its save and shutdown handler.
- **Save State** captures the current emulation state. The toolbar saves it in this browser by default. Retro Player Settings → Save state location sets the default for the next launch. **Load State** restores it. Under **Settings → Save States → Save State Location**, choose **Download** to export a state or load one from a file. Use the same cartridge and core version when restoring.
- **Quick Save / Quick Load** use the current session’s quick slots. The Context Menu exposes both actions. In Settings → Save States, choose a slot from 1 to 9. The default shortcuts are 1 to save, 2 to load and 3 to cycle slots. Export a state file for use in another session.
- Each imported cartridge has a stable player filename derived from its system and full ROM content hash. Two different cartridges with the same display title have separate save files. Importing identical ROM bytes under a new name reuses the same identity.
- Saves belong to the current browser profile and site origin. Keep an exported backup before changing devices, switching origins, or clearing site data.

The integration uses the native runtime's control, save, fullscreen, and audio tools. Each launch creates a fresh same-origin player frame and loads the ROM through a temporary object URL. Exit releases the URL, navigates the player document through the browser’s native exit lifecycle, and removes the frame. Runtime assets resolve relative to the deployed site directory. [EmulatorJS options](https://emulatorjs.org/docs/options/) · [4.2.3 save filesystem and exit handler](https://github.com/EmulatorJS/EmulatorJS/blob/v4.2.3/data/src/GameManager.js)
