# Retro Player

Play Game Boy Advance and Nintendo DS games in your browser. Import your own ROMs. Games and saves stay on your device, and solo play works offline once the site is cached.

[Play Retro Player](https://yaoxiangli.github.io/retro-player/) · [Controls and saves](PLAYER.md) · [Licenses](vendor/emulatorjs/README.md)

## Development

From the repository root, run `python3 -m http.server 8000` and open `http://localhost:8000`.

Run `python3 scripts/build-offline.py` after changing site assets. GitHub Pages publishes directly from the root of `main`.
