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

test('the 3D view comes back after the graphics driver resets', async () => {
  const app = await openApp();
  const canvas = app.page.locator('.viewport canvas');
  await app.page.waitForTimeout(2500);
  const before = await canvas.screenshot();
  // What sleep, a driver update or a switch between graphics cards does to the page.
  await canvas.evaluate(async (c) => {
    const reset = c.getContext('webgl2').getExtension('WEBGL_lose_context');
    const event = (name) => new Promise((done) => c.addEventListener(name, done, { once: true }));
    const lost = event('webglcontextlost');
    reset.loseContext();
    await lost;
    await new Promise((done) => setTimeout(done, 100));
    const restored = event('webglcontextrestored');
    reset.restoreContext();
    await restored;
  });
  await app.page.waitForTimeout(1000);
  const after = await canvas.screenshot();
  // A blank view compresses to a small fraction of the real one.
  assert.ok(after.length > before.length * 0.8, `${after.length} against ${before.length} bytes`);
  await app.close();
});
