# GBA trade protocol v3

ROM identity is the system plus SHA-256 of all cartridge bytes. The eight-hex invite hint selects a library candidate. Both devices hash the local ROM and negotiate the full digest before transferring a save. The signaling ID identifies a session, and a player code identifies the requesting browser for this session only.

The guest consents before opening signaling. The encrypted offer carries version 3, consent, ROM hash and SDP. The host checks the version, consent and ROM hash, displays the game and guest code, then accepts or declines. Cancel can terminate a pending request. Only approved peers exchange game media and an ordered, reliable WebRTC data channel. Opening the invitation does not grant microphone access.

| Message | Direction | Receiver action |
|---|---|---|
| begin, binary chunks, end | Guest to host for original, host to guest for checkpoint/final | Check size, kind, order and SHA-256. Load the original or commit the checkpoint. |
| received | Receiver to sender | Acknowledge the verified payload after the save handler completes. |
| keys | Guest to host | Apply the 10-bit mask for at most 1.5 seconds. Held input renews every 250 ms. Background, pause and leave send zero immediately. |
| pause-request | Guest to host | Ask the host to change pause state. |
| pause / resume | Host to guest | Mirror the host's pause state. |
| finish | Guest to host | Ask the host to stop stepping and complete the trade. |
| finished | Host to guest | Both final snapshots are persisted and guest storage has acknowledged the final payload. |
| finished-ack | Guest to host | Guest has verified its final save in the solo core and IDBFS. Host clears this session’s guest copies, then closes. |

The host also starts finish locally. Repeated requests while finishing do no additional work. Completion waits for any ongoing periodic write. A stable changed snapshot is stored periodically. A final snapshot is stored even when unchanged. The host retains its own checkpoint and a separate guest recovery copy before sending the guest's final bytes. A finish timeout or disconnect is reported as interrupted. There is no atomic transaction spanning two browsers. A relaunch resumes from the latest committed local data.

Native single-player battery data stays in EmulatorJS IDBFS. The existing settings store holds per-session originals, per-cartridge pending data, the pre-import backup, and the latest verified import receipt. Records include cartridge ID and SHA-256, player role, session ID, schema version, creation time, token, kind and payload SHA-256. Legacy pending records are bound by their existing full-ROM database key. Their historical role and session cannot be reconstructed. Choosing the original archives the interrupted pending record.

Recovery hashes the ROM, validates the pending record, preserves the prior battery file, writes the native slot, reloads and restarts the core, flushes native save memory, then compares both the mounted save and persisted IDBFS file to the checkpoint digest. A single IndexedDB transaction stores the receipt and removes the matching pending token. A newer token survives. If restoration fails, the original backup is reapplied and the pending record remains retriable.

The final confirmation messages carry the digest of the final Guest save. An older protocol cannot acknowledge this handshake. The separate version-1 recovery database retains the last committed guest checkpoint and final copy on timeout, refusal to confirm, or disconnect. Host-side automatic cleanup covers only the acknowledged session and cartridge. Manual transfer uses a .retrotrade file containing the cartridge identity, metadata, checksum and battery bytes. Each device verifies the selected ROM and payload before using the file.
