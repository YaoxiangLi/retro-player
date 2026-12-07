const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = name=>fs.readFileSync(path.resolve(__dirname,'..',name),'utf8');
for (const [page,modules] of [
  ['index.html',['js/app.js','js/link/trade.js','js/offline.js','js/ui/guest-recovery.js']],
  ['watch.html',['js/watch/viewer.js']], ['player.html',['js/player/frame.js']]
]) {
  const ids=Array.from(source(page).matchAll(/\bid="([^"]+)"/g),m=>m[1]);
  assert.equal(ids.length,new Set(ids).size,'Duplicate IDs in '+page);
  for(const mod of modules) for(const match of source(mod).matchAll(/(?:\$|getElementById)\(['"]([^'"]+)['"]\)/g)) {
    assert.ok(ids.includes(match[1]),mod+' requires #'+match[1]+' in '+page);
  }
}
console.log('Page DOM contracts passed.');
