#!/usr/bin/env bash
# Install the upstream release runtime and its mGBA and melonDS builds.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
dest="$root/vendor/emulatorjs"
url=https://github.com/EmulatorJS/EmulatorJS/releases/download/v4.2.3/4.2.3.7z
digest=07d451bc06fa3ad04ab30d9b94eb63ac34ad0babee52d60357b002bde8f3850b
if (( $# > 1 )); then
    echo "Usage: $0 [path/to/4.2.3.7z]" >&2
    exit 2
fi
if [[ -e "$dest/data" ]]; then
    echo "The runtime directory already exists at $dest/data. Move it before reinstalling." >&2
    exit 1
fi
work=$(mktemp -d "$dest/.install-XXXXXXXX")
trap 'rm -rf "$work"' EXIT
if (( $# )); then
    archive=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
else
    archive="$work/4.2.3.7z"
    curl --fail --location --retry 3 --output "$archive" "$url"
fi
if command -v sha256sum >/dev/null; then
    actual=$(sha256sum <"$archive")
else
    actual=$(shasum -a 256 <"$archive")
fi
if [[ ${actual%% *} != "$digest" ]]; then
    echo "SHA-256 mismatch for the EmulatorJS release archive." >&2
    exit 1
fi
mkdir "$work/extracted"
cd "$work/extracted"
if command -v 7zz >/dev/null; then
    7zz x -y "$archive" >/dev/null
elif command -v 7z >/dev/null; then
    7z x -y "$archive" >/dev/null
elif command -v bsdtar >/dev/null; then
    bsdtar -xf "$archive"
else
    cmake -E tar xf "$archive"
fi
loader=$(find . -type f -path '*/data/loader.js' -print -quit)
[[ -n "$loader" ]] || { echo "Missing data/loader.js in release archive" >&2; exit 1; }
data=$(dirname "$loader")
for path in emulator.min.js emulator.min.css cores/mgba-wasm.data cores/mgba-legacy-wasm.data cores/mgba-thread-wasm.data cores/mgba-thread-legacy-wasm.data cores/reports/mgba.json cores/melonds-wasm.data cores/melonds-legacy-wasm.data cores/melonds-thread-wasm.data cores/melonds-thread-legacy-wasm.data cores/reports/melonds.json; do
    [[ -s "$data/$path" ]] || { echo "Missing upstream runtime file $path" >&2; exit 1; }
done
# Preserve notices shipped alongside the data directory.
mkdir -p "$dest/notices"
while IFS= read -r -d '' notice; do
    relative=${notice#./}
    mkdir -p "$dest/notices/$(dirname "$relative")"
    cp "$notice" "$dest/notices/$relative"
done < <(find . -type f \( -iname '*license*' -o -iname '*copying*' -o -iname '*notice*' \) -print0)
# Retain the GBA and DS runtimes and all common assets.
find "$data/cores" -maxdepth 1 -type f -name '*.data' ! -name 'mgba-*.data' ! -name 'melonds-*.data' -delete
rm -f "$data/cores/ppsspp-assets.zip"
python3 "$root/scripts/patch-runtime.py" "$data"
mv "$data" "$dest/data"
echo "Installed EmulatorJS 4.2.3 with mGBA and melonDS in $dest/data."
