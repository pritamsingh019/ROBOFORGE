import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp } from './helpers.mjs';

test('construction and parameters change the configuration and the motion', async () => {
  const app = await openApp();
  const { page, button, stage } = app;
  await stage('Construct');

  // Dragging the payload off the deck in the 3D view removes it and its mass.
  const mass = await app.number('Total mass');
  await page.waitForTimeout(2000);
  const view = await page.locator('.viewport canvas').boundingBox();
  const at = (fx, fy) => [view.x + view.width * fx, view.y + view.height * fy];
  await page.mouse.move(...at(0.5, 0.4));
  await page.mouse.down();
  await page.mouse.move(...at(0.3, 0.5), { steps: 8 });
  await page.mouse.move(...at(0.08, 0.6), { steps: 8 });
  await page.mouse.up();
  await button('Fit payload').waitFor();
  assert.ok((await app.number('Total mass')) < mass - 5.9);
  await button('Undo (Ctrl+Z)').click();
  assert.equal(await app.number('Total mass'), mass);

  // Without a wheel or battery the rover may not run.
  await button('Remove battery').click();
  assert.equal(await button('Run experiment').isDisabled(), true);
  await button('Fit battery').click();
  assert.equal(await button('Run experiment').isDisabled(), false);

  // Wheel size and motor speeds change the calculated motion.
  await app.part('Drive');
  const speed = await app.number('Driving speed');
  await app.set('Wheel diameter value', 60);
  assert.ok((await app.number('Driving speed')) < speed * 0.6);
  await button('Undo (Ctrl+Z)').click();
  assert.equal(await app.row('Path'), 'Straight');
  await app.set('Right motor speed value', 90);
  assert.notEqual(await app.row('Path'), 'Straight');

  // Removing the sensor removes detection: the rover drives into the slab unbraked.
  await button('Undo (Ctrl+Z)').click();
  await button('Remove sensor').click();
  assert.match(await app.run(), /Mission aborted/);
  await stage('Investigate');
  const log = await page.locator('.log').innerText();
  assert.match(log, /Slab A/);
  assert.doesNotMatch(log, /detected/i);
  await app.close();
});

test('mismatched motors bend the measured path', async () => {
  const app = await openApp();
  await app.stage('Program');
  await app.button('Clear program').click();
  await app.button('Forward').click();
  await app.set('Distance in metres', 1.5);
  await app.run();
  assert.ok(Math.abs(await app.number('Heading')) < 0.1);
  await app.stage('Construct');
  await app.part('Drive');
  await app.set('Left motor speed value', 90);
  await app.run();
  assert.ok((await app.number('Heading')) > 20);
  await app.close();
});

test('programs: blocks execute, branches follow the sensor, programs are saved', async () => {
  const app = await openApp();
  const { page, button, stage } = app;
  await stage('Program');
  assert.equal(
    await page.getByRole('combobox', { name: 'How long to repeat' }).inputValue(),
    'forever',
  );
  await button('Clear program').click();
  await button('Forward').click();
  await app.set('Distance in metres', 1);
  await button('Turn').click();
  await page.getByRole('textbox', { name: 'Name for this program' }).fill('Go and turn');
  await button('Save').click();
  await app.run();
  assert.ok(Math.abs((await app.number('Heading')) - 90) < 2);
  assert.ok(Math.abs((await app.number('Distance travelled')) - 1) < 0.03);

  await stage('Program');
  await button('Clear program').click();
  await page.locator('.library li', { hasText: 'Go and turn' }).getByText('Load').click();
  assert.equal(await page.locator('.block').count(), 2);

  // Blocked Side: the scanner program takes the free side and succeeds.
  await stage('Design');
  await page.getByRole('radio', { name: /Blocked Side/ }).click();
  await app.part('Sensor');
  await page.getByRole('radio', { name: /Planar scanner/ }).click();
  await app.set('Range setting value', 1.2);
  await stage('Program');
  await page.locator('.library li', { hasText: 'Choose the free side' }).getByText('Load').click();
  assert.match(await app.run(), /Mission complete/);
  await app.close();
});
