const assert = require('node:assert/strict');

module.exports = async function verifyNetworkOptions(page, url) {
  await page.goto(url + '#settings');
  await page.locator('#networkSettings summary').click();
  await page.getByLabel('Signaling server').fill('wss://signaling.test/peerjs');
  await page.getByLabel('TURN relay', {exact:true}).fill('turns:relay.test:443?transport=tcp');
  await page.getByLabel('TURN username').fill('test-user');
  await page.getByLabel('TURN password').fill('test-secret');
  await page.getByLabel('Use only my TURN relay').check();
  await page.getByRole('button', {name:'Save connection settings'}).click();
  await page.reload();
  const result = await page.evaluate(async () => {
    const {makePeer} = await import('./js/watch/connection.js');
    const {networkOptions,inviteFragment,readInvitation} = await import('./js/watch/network.js');
    const options = networkOptions();
    const invite = inviteFragment('test-host','test-key',options.endpoint);
    const session = makePeer(() => {});
    try {
      const config = session.peer.getConfiguration();
      return [config.iceTransportPolicy, config.iceServers[0].urls[0],
        readInvitation('#' + invite).endpoint,invite.includes('test-secret')];
    } finally { session.close(); }
  });
  assert.deepEqual(result,['relay','turns:relay.test:443?transport=tcp','wss://signaling.test/peerjs',false]);
  await page.close();
};
