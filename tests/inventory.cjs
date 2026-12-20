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
    await page.evaluate(async () => {
      const check = (v, label) => { if (!v) throw new Error(label); };
      const user = 'inventory';
      const root = await addCategory(user, "A's");
      const child = await addCategory(user, 'child', '📦', root);
      const platform = await addPlatform(user, 'Test');
      const id = await addPart(user, {name:'LED', quantity:2, category:'child', platforms:['Test'], minQty:3});
      await addPart(user, {name:'Zero', quantity:0});
      await updateCategory(child, 'new', '📦');
      await updatePlatform(platform, 'Board', '#123456');
      check((await getParts(user, {category:'new', platform:'Board'})).length === 1, 'rename');
      check((await getParts(user, {lowStock:true})).length === 1, 'minimum disabled');
      await adjustQty(id, -10);
      check((await getLog(user,id))[0].meta.delta === -2, 'clamp');
      const copy = await exportUserData(user);
      // Force an IndexedDB failure after deleting old records, before commit.
      const bad = structuredClone(copy);
      bad.parts[1].notesForTest = () => {};
      let failed = false;
      try { await importUserData(user, bad); } catch { failed = true; }
      check(failed && (await getPartById(id))?.name === 'LED', 'rollback');
      await importUserData(user, copy);
      const cats = await getCategories(user);
      check(cats[1].parentId === cats[0].id, 'category parent');
      check((await getParts('abc')).length === 1, 'account isolation');
      for (const profile of PROFILE_ORDER) {
        await seedDefaults(profile, profile);
        const snapshot = await exportUserData(profile);
        validateBackup(snapshot);
        check(profile !== 'blank' || !snapshot.parts.length, 'blank profile');
      }
    });
    await page.click('#loginSwitchLink');
    await page.fill('#loginUser','mobile');
    await page.fill('#loginPass','test');
    await page.click('#authBtn');
    await page.waitForSelector('.profile-card-big');
    await page.evaluate(() => selectProfile('blank'));
    await page.evaluate(() => openCategoryManager());
    await page.click('#modalBody .icon-opt');
    assert.equal(await page.inputValue('#newCatIcon'), '💡');
    await page.fill('#newCatName', "LED's");
    await page.click('#modalBody .btn-primary');
    await page.click('#modalBody .manager-item .btn-secondary');
    assert.equal(await page.inputValue('#editCatName'), "LED's");
    await page.evaluate(() => handleAndroidBack());
    await page.click('[onclick="openAddPart()"]');
    await page.fill('#pf_name','Cable & LED');
    await page.fill('#pf_quantity','2.5');
    await page.click('#modalFooter .btn-primary');
    await page.click('.part-card');
    await page.waitForSelector('#qtyInput');
    assert.equal(await page.textContent('#modalTitle'), 'Cable & LED');
    await page.fill('#qtyInput','3.75');
    await page.click('[onclick^="applyQtyInput"]');
    await page.waitForSelector('.part-card-stock:text-is("3.75")');
    await page.evaluate(async () => {
      await handleImportedJson(JSON.stringify(await exportUserData('blank')));
    });
    await page.click('#appConfirmCancel');
    await page.reload();
    await page.waitForSelector('.part-card-stock:text-is("3.75")');
    await page.evaluate(async () => {
      await handleImportedJson(JSON.stringify(await exportUserData('blank')));
    });
    await page.click('#appConfirmOk');
    await page.waitForSelector('#mainContent .empty-title');
    console.log('Passed rollback, profiles, account isolation, mobile form, reload, restore and cancellation');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
