# Playing a cartridge

Choose **Import game** and select a raw .gba or .nds file. Open **Game Library** and select **Play**.

## Offline play, controllers and sharing

Wait for **Ready offline** in the library on your first visit. On an iPhone or iPad, choose **Add to Home Screen** from the Share menu and let the installed app finish its own offline setup. Games and saves are stored in the browser profile. Export your saves before clearing site data or moving between browser and Home Screen profiles.

Tap the speed button or press **F** to toggle fast-forward, including in fullscreen. Pick **2×**, **3×**, or **4×** under **Settings → Fast-forward speed**. The selected speed is a target and depends on the device and game. Choose a different keyboard shortcut under **Settings → Fast-forward key**. For a Bluetooth or USB controller, use **Menu → Set fast-forward button** to bind a spare button. Press it once for fast-forward and again for normal speed. **Identify buttons** can remap the full controller.

Press **Shift + R** to reset a single-player game. This restarts the cartridge and discards unsaved progress. Under **Settings → Reset game shortcut**, choose **R** or **Off** if preferred. A single **R** takes priority over other bindings for that key.

For GBA, hold **B** on the keyboard to rewind and release it to resume. The console’s B button is still **X**. You can change the rewind key in **Control Settings**. Existing custom bindings and explicit rewind preferences are preserved. Rewind uses memory and only covers recent play in the current session. With rewind enabled, importing a GBA save reopens the game to clear the previous rewind history. This ends any active watch session.

Cheats are disabled by default. Turn on **Settings → Enable cheats** before launching a game to show the emulator’s cheat menu.

While a game is running, choose **Menu → Invite to watch** and send the private link to a friend. Opening the link starts watching automatically. Open the same menu to stop sharing. Watching needs an internet connection and a browser with game capture support. Invitations use PeerJS public signaling and its free relay when available. Each invite supports one viewer. If the browser starts the stream muted, tap **Enable sound**. Shared sound follows the host’s game volume.

The invitation service sees network candidates for a temporary WebRTC data channel. The game connection details are encrypted using the private invite.

If the invitation service is blocked, both people can choose **Connect through chat** in the same room after a failed connection. Keep the original invite open. If your friend has no link yet, send the chat invite from the sharing panel. Your friend creates a request code and sends it back. Paste it, then send the reply code for them to paste. Use a private conversation with your friend. Both browsers still need a direct connection or reachable TURN relay for the stream.

During a watch session, open **Chat and voice** to send messages or turn on your microphone. The host can reopen **Invite to watch** to find it. Each person controls their own microphone, which starts off. If your browser blocks incoming voice audio, use **Play voice audio**. The game mute button controls game sound separately.

## Restrictive networks

If a friend cannot reach the public signaling service, set a secure PeerServer WebSocket URL in **Settings → Connection settings** before creating a watch or link invitation. Use the full endpoint, such as `wss://your-server.example/peerjs`. If the host cannot open a watch room on the custom server, Retro Player tries the public server. Both devices must reach the server listed in the invite. [Self-hosting PeerServer](https://peerjs.com/server/getting-started)

For networks that block direct media connections, enter a TURN URL and the credentials issued by your provider. A provider that supports TURN over TLS on TCP port 443 can be useful on networks that block UDP. Each peer can configure its own reachable relay. Select **Use only my TURN relay** to force a relay path for testing or when direct connections fail. This requires a working TURN account and carries the game stream through that relay. TURN credentials stay in the current browser tab. PeerServer handles room setup and TURN relays audio, video, and controller data when necessary. No relay account is provisioned with Retro Player. [WebRTC transport requirements](https://www.rfc-editor.org/rfc/rfc8835#section-3.4)

## Nintendo DS

The player boots DS cartridges directly with melonDS. Import your own bios7.bin, bios9.bin and firmware.bin under **Settings → Nintendo DS firmware** for games that need them. Use **Menu → DS screen layout** during a game or **Settings → Nintendo DS screens** to change the arrangement, overall size, and position. Automatic stacks the screens in portrait and picks the layout that makes each screen larger in landscape. Hybrid layouts make one screen larger. The touchscreen follows the position of the lower DS screen.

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

Open **Control Settings** on the native toolbar to see or remap the bindings for Player 1. With a connected controller, press a button while the page has focus and select the controller in Control Settings if needed. On mobile, the GBA touch overlay provides a D-pad, A/B, shoulder buttons, Start, and Select. Touch controls sit below the game in portrait and use the space beside it in landscape. On iPhone Chrome, the game fits between the browser bars. To play without those bars, open Chrome’s Share menu, choose **Add to Home Screen**, then launch Retro Player from its icon. [Chrome Home Screen instructions](https://support.google.com/chrome/answer/15085120?co=GENIE.Platform%3DiOS) Connecting a controller hides them automatically. Fullscreen is available on the toolbar when the browser supports it. Browser gesture rules can require pressing that button even with fullscreen enabled in playback preferences. [EmulatorJS 4.2.3 control implementation](https://github.com/EmulatorJS/EmulatorJS/blob/v4.2.3/data/src/emulator.js)

## Saving and resuming

- **Cartridge saves** use each game's own save menu. EmulatorJS writes supported cartridge save memory to this site's IndexedDB. Choose **Menu → Export save** to download a short game-named .sav file. Open the same game and choose **Menu → Import save** to restore it. The initial system save interval is 30 seconds. Use **Exit game** when finished so the player can run its save and shutdown handler.
- **Save State** captures the current emulation state. The toolbar saves it in this browser by default. Retro Player Settings → Save state location sets the default for the next launch. **Load State** restores it. Under **Settings → Save States → Save State Location**, choose **Download** to export a state or load one from a file. Use the same cartridge and core version when restoring.
- **Quick Save / Quick Load** use the current session’s quick slots. The Context Menu exposes both actions. In Settings → Save States, choose a slot from 1 to 9. The default shortcuts are 1 to save, 2 to load and 3 to cycle slots. Export a state file for use in another session.
- Each imported cartridge has a stable player filename derived from its system and full ROM content hash. Two different cartridges with the same display title have separate save files. Importing identical ROM bytes under a new name reuses the same identity.
- Saves belong to the current browser profile and site origin. Keep an exported backup before changing devices, switching origins, or clearing site data.

The integration uses the native runtime's control, save, fullscreen, and audio tools. Each launch creates a fresh same-origin player frame and loads the ROM through a temporary object URL. Exit releases the URL, navigates the player document through the browser’s native exit lifecycle, and removes the frame. Runtime assets resolve relative to the deployed site directory. [EmulatorJS options](https://emulatorjs.org/docs/options/) · [4.2.3 save filesystem and exit handler](https://github.com/EmulatorJS/EmulatorJS/blob/v4.2.3/data/src/GameManager.js)

## Trade in a GBA game

Open **Menu → Trade with a friend** and share the invite. Your friend opens it on a device with the same game revision and their own in-game progress. The guest chooses **Allow trade** to share their own temporary battery save and gameplay input with the host. The host sees the requesting player's code and the matching game and chooses **Allow trade**. Either player can decline or cancel. Both must use the current trade protocol. Watch invitations continue to open directly.

During the session, your game is on the left and your friend’s is on the right. In LeafGreen, visit the Cable Club upstairs in a Pokémon Center and choose Trade Center. Once both games finish saving, either player can select **Return to game**. Each device resumes solo from its own cartridge save. An interrupted connection uses the most recent progress stored on that device.


The host temporarily holds a guest recovery copy in local IndexedDB. A clean finish waits for both final saves and verification in the guest’s solo emulator before clearing those host-side guest copies. On interruption, the host can use **Settings → Guest trade recovery** to export a copy privately. The guest selects their matching ROM and the recovery file in the same panel, then opens the game. Existing pending progress takes priority. After the guest confirms recovery, the host can delete the copy. If the connection drops, reopen the game to use the most recent checkpoint stored on this device. If recovery fails, choose **Retry trade save** after freeing device storage, or **Restore pre-trade backup** to return to the session's original progress. The failed checkpoint is archived before the backup is selected. Clearing browser storage removes these copies.

Choose **Settings → Language** for English or 简体中文. The choice is saved on this device and works offline. 游戏语言取决于 ROM；界面语言可在「设置 → 语言」切换。
