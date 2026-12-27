import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp } from './helpers.mjs';

test('works with the network switched off', async () => {
  const app = await openApp();
  await app.page.waitForLoadState('networkidle');
  await app.context.setOffline(true);
  assert.match(await app.run(), /Mission aborted/);
  for (const s of ['Design', 'Construct', 'Program', 'Predict', 'Investigate', 'Optimize']) {
    await app.stage(s);
    assert.equal(await app.page.locator('.dock-head h1').innerText(), s);
  }
  await app.close();
});

test('learning: a quiz answer is checked and kept', async () => {
  const app = await openApp();
  const { page, button } = app;
  await app.part('Learn');
  await button('Quiz').click();
  await page.getByRole('radio', { name: '1.5 times as fast' }).click();
  assert.match(await page.locator('.dock.right').innerText(), /1 of 8 answered correctly/);
  await page.waitForTimeout(400);
  await page.reload();
  await app.part('Learn');
  await button('Quiz').click();
  assert.match(await page.locator('.dock.right').innerText(), /1 of 8 answered correctly/);
  await app.close();
});

for (const [width, height] of [
  [390, 844],
  [1024, 768],
  [1366, 768],
  [1920, 1080],
]) {
  test(`no stage overflows sideways at ${width} px`, async () => {
    const app = await openApp({ width, height });
    for (const s of ['Design', 'Construct', 'Program', 'Predict', 'Investigate', 'Optimize']) {
      await app.stage(s);
      const wide = await app.page.evaluate(() =>
        [document.documentElement, ...document.querySelectorAll('.dock-body')]
          .filter((e) => e.scrollWidth > e.clientWidth + 1)
          .map((e) => e.className || 'page'),
      );
      assert.deepEqual(wide, [], s);
    }
    await app.close();
  });
}
