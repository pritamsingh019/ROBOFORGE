import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp } from './helpers.mjs';

test('fail, investigate, correct, succeed, compare and reopen', async () => {
  const app = await openApp();
  const { page, button, stage } = app;

  // Predict with estimates, then run the starter design, which cannot stop in time.
  await stage('Predict');
  await page.getByRole('radio', { name: 'Reaches the beacon without contact' }).click();
  await page.getByRole('textbox', { name: 'Finishes after, s' }).fill('20');
  await page.getByRole('textbox', { name: /^Why/ }).fill('The sensor looks far enough ahead.');
  const first = await app.run('Run and compare');
  assert.match(first, /Mission aborted/);
  assert.match(first, /reaches the beacon.*did not|disagreed|not/s);

  // The collision is recorded, and the evidence links to the frame it came from.
  await page.locator('.verdict').getByRole('button', { name: 'Investigate' }).click();
  const evidence = page.locator('table.evidence');
  assert.match(await evidence.innerText(), /First detection[\s\S]*Impact/);
  const time = evidence.locator('tr', { hasText: /^Impact/ }).locator('.time');
  const impact = parseFloat(await time.innerText());
  await time.click();
  assert.ok(Math.abs((await app.number('Mission clock')) - impact) < 0.011);
  assert.equal(await app.number('Collisions'), 1);
  assert.match(await page.locator('.log').innerText(), /Slab A/);

  // The suggested correction changes only the design, and changes the outcome.
  await button('Apply correction and predict').click();
  assert.match(await page.locator('.dock.left').innerText(), /Range setting\s*0\.3 m → /);
  await page.getByRole('radio', { name: 'Reaches the beacon without contact' }).click();
  assert.match(await app.run('Run and compare'), /Mission complete/);

  // Comparison and an independent re-simulation.
  await stage('Optimize');
  const compare = page.locator('.dock.right');
  assert.match(await compare.innerText(), /Collisions\s+1\s+0\s+−1/);
  assert.match(await compare.innerText(), /Completed\s+No\s+Yes/);
  await button('Re-simulate and check').click();
  assert.match(await app.row('Re-simulated'), /identical/);
  const fingerprint = await app.row('Trace fingerprint');
  assert.match(
    await page.locator('.runs').innerText(),
    /Run 2[\s\S]*: correct[\s\S]*Run 1[\s\S]*: incorrect/,
  );

  // Reopening restores the runs, and repeating the same inputs gives the same trace.
  await page.waitForTimeout(400);
  await page.reload();
  await stage('Optimize');
  assert.equal(await page.locator('.runs > li').count(), 2);
  await app.run();
  await stage('Optimize');
  assert.equal(await app.row('Trace fingerprint'), fingerprint);
  await app.close();
});

test('a sweep point matches the experiment run at the same value', async () => {
  const app = await openApp();
  const { page, button, stage } = app;
  await stage('Optimize');
  await button('Parameter sweep').click();
  await app.set('Sweep from', 0.3);
  await app.set('Sweep to', 0.9);
  await app.set('Number of runs', 3);
  await button('Run 3 simulations').click();
  await page.getByText('What this shows').waitFor();
  const rows = page.locator('table.compact tbody tr');
  assert.match(await rows.nth(0).innerText(), /Mission aborted/);
  const swept = (await rows.nth(1).innerText()).trim().split(/\s+/);
  assert.match(swept.join(' '), /^0\.6 Mission complete/);
  const time = parseFloat(swept[3]);

  await rows.nth(1).getByRole('button', { name: 'Use' }).click();
  await app.run();
  await stage('Optimize');
  await button('Experiments').click();
  const measured = await page
    .locator('table.data tr', { hasText: 'Travel time' })
    .locator('td')
    .last()
    .innerText();
  assert.ok(Math.abs(parseFloat(measured) - time) <= 0.05, `${measured} against ${time}`);
  await app.close();
});
