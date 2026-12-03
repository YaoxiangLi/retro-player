"""Reproduce Retro Player's two source-level changes to the pinned 4.2.3 frontend."""
from pathlib import Path
import sys

data = Path(sys.argv[1])
def replace(path, old, new):
    text = path.read_text()
    if text.count(old) != 1:
        raise RuntimeError(f"Unexpected upstream source in {path}")
    path.write_text(text.replace(old, new))

# The release uses this URL for its localhost-only version check.
for path in [data / "src/emulator.js", data / "emulator.min.js"]:
    replace(path, "https://cdn.emulatorjs.org/stable/data/version.json",
            "./vendor/emulatorjs/data/version.json")

# Explicitly flush the mounted IDBFS volume after RetroArch writes its SRAM.
# Emscripten documents FS.syncfs(false, callback) for this operation.
replace(data / "src/GameManager.js", "//this.FS.syncfs(false, () => {});",
        "this.FS.syncfs(false, error => { if (error) console.error(error); });")
replace(data / "emulator.min.js",
        'this.EJS.callEvent("saveSaveFiles",this.getSaveFile(!1))}',
        'this.EJS.callEvent("saveSaveFiles",this.getSaveFile(!1)),this.FS.syncfs(!1,e=>{if(e)console.error(e)})}')

# Exit once with the current SRAM. Keep IDBFS mounted until pending writes finish.
replace(data / "src/GameManager.js",
        "this.saveSaveFiles();\n                this.functions.restart();\n                this.saveSaveFiles();",
        "this.saveSaveFiles();")
replace(data / "src/GameManager.js", '            this.FS.unmount("/data/saves");\n', '')
replace(data / "emulator.min.js", "(this.saveSaveFiles(),this.functions.restart(),this.saveSaveFiles())",
        "this.saveSaveFiles()")
replace(data / "emulator.min.js", 'this.FS.unmount("/data/saves"),', '')

# A focused game can be closed before the periodic checkpoint. Flush on browser
# focus loss and keep the IDB transaction alive while the host waits to navigate.
focus_checkpoint = """
        window.addEventListener("blur", () => {
            if (!this.EJS.started || parent === window || !parent.document.hasFocus()) return;
            const flush = () => new Promise(resolve => this.saveSaveFiles(resolve));
            if (navigator.locks) {
                navigator.locks.request("retro-player:checkpoint:" + location.pathname, flush);
            } else {
                flush();
            }
        });
"""
replace(data / "src/GameManager.js", '        this.EJS.on("exit", () => {',
        focus_checkpoint + '        this.EJS.on("exit", () => {')
replace(data / "emulator.min.js", 'this.EJS.on("exit",(()=>{this.EJS.failedToStart',
        focus_checkpoint.strip() + 'this.EJS.on("exit",(()=>{this.EJS.failedToStart')
for path in [data / "src/GameManager.js", data / "emulator.min.js"]:
    compact = path.name == "emulator.min.js"
    replace(path, 'saveSaveFiles(){' if compact else 'saveSaveFiles() {',
            'saveSaveFiles(done){' if compact else 'saveSaveFiles(done) {')
    replace(path, 'if(e)console.error(e)' if compact else 'if (error) console.error(error);',
            'if(e)console.error(e);if(done)done()' if compact else
            'if (error) console.error(error); if (done) done();')

# Store user-imported firmware alongside the ROM in the virtual filesystem.
for name in ["src/GameManager.js", "emulator.min.js"]:
    replace(data / name, 'savefile_directory = ', 'system_directory = /\\nsavefile_directory = ')


# WebKit can provide WebGL and game audio while omitting MediaRecorder.
replace(data / 'src/emulator.js', '!MediaRecorder.isTypeSupported("video/" + format)', 'globalThis.MediaRecorder && !globalThis.MediaRecorder.isTypeSupported("video/" + format)')
replace(data / 'emulator.min.js', 'MediaRecorder.isTypeSupported("video/"+t)||delete b[t]', '(!globalThis.MediaRecorder||globalThis.MediaRecorder.isTypeSupported("video/"+t))||delete b[t]')

# Browser slot indices may be sparse after a controller disconnects.
for name, event in [("src/emulator.js", "e"), ("emulator.min.js", "t")]:
    path = data / name
    old = f"this.gamepad.gamepads[{event}.gamepadIndex]"
    source = path.read_text()
    if source.count(old) != 4:
        raise RuntimeError(f"Unexpected gamepad lookup in {path}")
    path.write_text(source.replace(old, f"this.gamepad.gamepads.find(p=>p.index==={event}.gamepadIndex)"))

for name in ["src/emulator.js", "src/GameManager.js", "emulator.min.js"]:
    path = data / name
    path.write_text("// Modified by Retro Player on 2026-12-02. See vendor/emulatorjs/README.md.\n"
                    + path.read_text())
