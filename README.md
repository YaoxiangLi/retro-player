# Retro Player

Play Game Boy Advance and Nintendo DS games in your browser. Import your own ROMs. Trade shares a temporary battery save with the host after both players agree, and solo play works offline once the site is cached.

[Play Retro Player](https://yaoxiangli.github.io/retro-player/) · [Controls and saves](PLAYER.md) · [Licenses](vendor/emulatorjs/README.md)

## Development

From the repository root, run `python3 -m http.server 8000` and open `http://localhost:8000`.

Install the pinned development dependencies with `npm install`, install Playwright browsers with `npx playwright install --with-deps`, then run `npm test`. Firefox graphics tests on headless Linux may need Xvfb and a headed launch.

Run `python3 scripts/build-offline.py` after changing site assets. GitHub Actions checks the offline inventory and runs the test suite before deploying selected files from `main` to GitHub Pages.
