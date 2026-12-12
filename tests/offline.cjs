// Close the HTTP server and relaunch Chromium with the original browser profile.
// Each test imports its first cartridge after the site has gone offline.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const {verifyGame} = require('./browser.cjs');
const verifyDS = require('./player-nds.cjs');

const types = {
  '.mjs': 'text/javascript', '.wasm': 'application/wasm',
  '.css': 'text/css', '.html': 'text/html', '.js': 'text/javascript',
  '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json'
};

async function offlineColdStart(chromium, PNG, site, verify, launchOptions = {}) {
  const prefix = '/retro-player/';
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'retro-offline-'));
  const server = http.createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, 'http://localhost').pathname;
      const file = path.resolve(site, pathname.slice(prefix.length) || 'index.html');
      if (!pathname.startsWith(prefix) || !file.startsWith(site + path.sep)) throw Error('Unknown path');
      const bytes = await fs.readFile(file);
      res.writeHead(200, {'content-type': types[path.extname(file)] || 'application/octet-stream',
        'content-length': bytes.length, 'cache-control': 'no-store'});
      res.end(bytes);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  let context;
  const open = () => chromium.launchPersistentContext(profile, {headless:true,
    args:['--enable-unsafe-swiftshader'], ...launchOptions});
  const closeServer = () => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  });
  const previous = process.env.TEST_URL;
  try {
    await new Promise((resolve,reject) => {
      server.once('error', reject);
      server.listen(0,'127.0.0.1',resolve);
    });
    const url = 'http://127.0.0.1:' + server.address().port + prefix;
    process.env.TEST_URL = url;
    context = await open();
    const page = await context.newPage();
    await page.goto(url);
    await page.locator('#offlineStatus').filter({hasText:'Ready offline'}).waitFor({state:'attached', timeout:120000});
    assert.ok(await page.evaluate(async () => Boolean((await navigator.serviceWorker.ready).active)));
    await context.close();
    context = null;
    await closeServer();
    context = await open();
    await context.setOffline(true);
    await verify(await context.newPage(), PNG, url);
    console.log('Passed offline cold start for ' + verify.name);
  } finally {
    if (previous === undefined) delete process.env.TEST_URL;
    else process.env.TEST_URL = previous;
    await context?.close();
    if (server.listening) await closeServer();
    await fs.rm(profile,{recursive:true,force:true});
  }
}
module.exports = {offlineColdStart};

if (require.main === module) {
  (async () => {
    const {chromium} = require('playwright');
    const {PNG} = require('pngjs');
    const site = path.resolve(process.argv[2] || 'public');
    for (const verify of [verifyGame,verifyDS]) await offlineColdStart(chromium,PNG,site,verify);
  })().catch(error => { console.error(error); process.exitCode=1; });
}
