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
            'if(e)console.error(e);if(done)done(e)' if compact else
            'if (error) console.error(error); if (done) done(error);')

# Store user-imported firmware alongside the ROM in the virtual filesystem.
for name in ["src/GameManager.js", "emulator.min.js"]:
    replace(data / name, 'savefile_directory = ', 'system_directory = /\\nsavefile_directory = ')


# WebKit can provide WebGL and game audio while omitting MediaRecorder.
replace(data / 'src/emulator.js', '!MediaRecorder.isTypeSupported("video/" + format)', 'globalThis.MediaRecorder && !globalThis.MediaRecorder.isTypeSupported("video/" + format)')
replace(data / 'emulator.min.js', 'MediaRecorder.isTypeSupported("video/"+t)||delete b[t]', '(!globalThis.MediaRecorder||globalThis.MediaRecorder.isTypeSupported("video/"+t))||delete b[t]')

# Avoid copying cartridge RAM into JavaScript for an event with no listeners.
replace(data / 'src/GameManager.js', 'this.EJS.callEvent("saveSaveFiles", this.getSaveFile(false));', 'if (this.EJS.functions?.saveSaveFiles?.length) this.EJS.callEvent("saveSaveFiles", this.getSaveFile(false));')
replace(data / 'emulator.min.js', 'this.EJS.callEvent("saveSaveFiles",this.getSaveFile(!1))', 'this.EJS.functions?.saveSaveFiles?.length&&this.EJS.callEvent("saveSaveFiles",this.getSaveFile(!1))')

# Present fewer video frames at fast-forward speeds while retaining emulated frames.
for name in ["src/GameManager.js", "emulator.min.js"]:
    replace(data / name, 'system_directory = /\\n', 'fastforward_frameskip = true\\nsystem_directory = /\\n')

# Preserve saved codes while only applying them when cheats are enabled.
replace(data / 'src/emulator.js', '        if (!this.gameManager) return;\n        this.gameManager.setCheat(index, checked, code);', '        if (!this.gameManager || this.config.buttonOpts.cheat.visible === false) return;\n        this.gameManager.setCheat(index, checked, code);')
replace(data / 'emulator.min.js', 'cheatChanged(t,e,i){this.gameManager&&this.gameManager.setCheat(i,t,e)}', 'cheatChanged(t,e,i){this.gameManager&&!1!==this.config.buttonOpts.cheat.visible&&this.gameManager.setCheat(i,t,e)}')

# Leave display rotation under browser and player control in fullscreen.
replace(data / 'src/emulator.js', '                if (this.isMobile) {\n                    try {\n                        screen.orientation.lock(this.getCore(true) === "nds" ? "portrait" : "landscape").catch(e => {});\n                    } catch(e) {}\n                }\n', '')
replace(data / 'emulator.min.js', ',this.isMobile)try{screen.orientation.lock("nds"===this.getCore(!0)?"portrait":"landscape").catch((t=>{}))}catch(t){}', ');')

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
