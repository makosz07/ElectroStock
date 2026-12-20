const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({channel: 'chrome'});
  try {
    const page = await browser.newPage({viewport: {width: 360, height: 740}});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve('app/src/main/assets/index.html')).href);
    await page.waitForSelector('#loginView');
    const result = await page.evaluate(async () => {
      const id = await addPart('abc', {name:'R', quantity:1});
      await Promise.all(Array.from({length:20}, () => adjustQty(id, 1)));
      const after20 = (await getPartById(id)).quantity;
      const backup = await exportUserData('abc');
      await importUserData('abc', backup);
      const restored = (await getParts('abc'))[0];
      const history = (await getLog('abc', restored.id)).length;
      let rejected = false;
      try { await importUserData('abc', {}); } catch { rejected = true; }
      return {after20, history, rejected, items:(await getParts('abc')).length};
    });
    console.log(JSON.stringify(result));
    assert.deepEqual(result, {after20:21, history:21, rejected:true, items:1});
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
