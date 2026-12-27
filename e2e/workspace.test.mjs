import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { openApp } from './helpers.mjs';

test('arena edits are kept separate from the built-in mission and are simulated', async () => {
  const app = await openApp();
  const { page, button, stage } = app;
  await button('Arena editor').click();
  await button('Start with an empty arena').click();
  await button('Add slab').click();
  assert.equal(await page.locator('.parts > li').count(), 1);
  await stage('Program');
  await button('Clear program').click();
  await button('Forward').click();
  await app.set('Distance in metres', 6);
  assert.match(await app.run(), /Mission aborted/);
  await stage('Design');
  await button('Mission').click();
  await page.getByRole('radio', { name: /Corridor Breach/ }).click();
  assert.match(await page.locator('.view-title').innerText(), /^Corridor Breach\n/);
  await app.close();
});

test('projects are separate, and an exported project can be imported again', async () => {
  const app = await openApp();
  const { page, button, stage } = app;
  await app.run();
  const open = () => page.locator('.project-button').click();
  await open();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    button('Export project').click(),
  ]);
  const path = await file.path();
  assert.equal(JSON.parse(await readFile(path, 'utf8')).runs.length, 1);
  await button('New project').click();
  await stage('Optimize');
  assert.match(await page.locator('.dock.left').innerText(), /No finished runs/);
  await open();
  await page.locator('input[type=file]').setInputFiles(path);
  await page.locator('.toast').waitFor();
  assert.match(await page.locator('.toast').innerText(), /re-simulated 1 runs?/);
  await stage('Optimize');
  await page.locator('.runs > li').waitFor();

  // A damaged file is refused and nothing is lost.
  await open();
  await page.locator('input[type=file]').setInputFiles({
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"format":'),
  });
  await page.locator('.toast.bad').waitFor();
  assert.equal(await page.locator('.runs > li').count(), 1);
  await app.close();
});
