const path = require('node:path');
module.exports = {
  testDir:__dirname,
  testMatch:'p0.spec.cjs',
  timeout:120000,
  fullyParallel:true,
  workers:2,
  use:{launchOptions:{args:['--enable-unsafe-swiftshader']}},
  outputDir:path.resolve(__dirname,'../test-results'),
  webServer:{
    command:'python3 -m http.server 18498 --bind 127.0.0.1',
    cwd:path.resolve(__dirname,'..'),
    url:'http://127.0.0.1:18498'
  }
};
