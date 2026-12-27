// Qualifies the machine it runs on: graphics, frame rate, the three Corridor Breach
// configurations and every stage at the real window size. Evidence goes to qualification/.
//
//   node e2e/qualify.mjs             visible, maximised window
//   node e2e/qualify.mjs 1366x768    hidden window of a given size
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { after, test } from 'node:test';
import { openApp } from './helpers.mjs';

const [width, height] = process.argv[2]?.split('x').map(Number) ?? [null, null];
if (width === null) process.env.HEADED = '1';

const OUT = 'qualification';
const STAGES = ['Design', 'Construct', 'Program', 'Predict', 'Simulate', 'Investigate', 'Optimize'];
const CASES = [
  { range: 0.3, outcome: /Mission aborted/, finding: /detected too late to stop/ },
  { range: 0.6, outcome: /Mission complete/, finding: /no contact/ },
  { range: 1.4, outcome: /Mission aborted/, finding: /.+/ },
];

const report = {
  date: new Date().toISOString(),
  system: `${os.type()} ${os.release()} ${os.arch()}`,
  processor: `${os.cpus()[0]?.model.trim()} (${os.cpus().length} threads)`,
  memoryGB: Math.round(os.totalmem() / 2 ** 30),
  node: process.version,
  runs: [],
};
await mkdir(OUT, { recursive: true });
after(() => writeFile(`${OUT}/report.json`, JSON.stringify(report, null, 2)));

/** Time between displayed frames over a few seconds. */
const frameTimes = (page, seconds) =>
  page.evaluate(async (ms) => {
    const gaps = [];
    let last = await new Promise(requestAnimationFrame);
    const end = last + ms;
    while (last < end) {
      const now = await new Promise(requestAnimationFrame);
      gaps.push(now - last);
      last = now;
    }
    gaps.sort((a, b) => a - b);
    return {
      framesPerSecond: Math.round((1000 * gaps.length) / gaps.reduce((a, b) => a + b)),
      slowest5PercentMs: Math.round(gaps[Math.floor(gaps.length * 0.95)]),
    };
  }, seconds * 1000);

test('graphics, three configurations, scrubbing and comparison', async () => {
  const app = await openApp({ width, height });
  const { page, button, stage } = app;
  report.browser = page.context().browser().version();
  report.display = await page.evaluate(() => ({
    window: `${innerWidth} x ${innerHeight}`,
    screen: `${screen.width} x ${screen.height}`,
    scale: devicePixelRatio,
  }));
  report.graphics = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return null;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  });
  assert.ok(report.graphics, 'WebGL 2 is not available');
  report.hardwareRendering = !/swiftshader|llvmpipe|basic render|software/i.test(report.graphics);

  for (const { range, outcome, finding } of CASES) {
    await stage('Construct');
    await app.part('Sensor');
    await app.set('Range setting value', range);
    await button('Run experiment').click();
    await button('1×').click();
    const frames = await frameTimes(page, 3);
    await button('8×').click();
    const verdict = page.locator('.verdict');
    await verdict.waitFor({ timeout: 60_000 });
    assert.match(await verdict.innerText(), outcome);
    await stage('Investigate');
    const cause = await page.locator('.finding h2').innerText();
    assert.match(cause, finding);
    const time = await app.number('Mission clock');
    const collisions = await app.number('Collisions');
    await page.screenshot({ path: `${OUT}/range-${range.toFixed(2)}.png` });

    // Scrubbing to the middle shows that moment, not the end.
    const plot = await page.locator('.plot').boundingBox();
    await page.mouse.click(plot.x + plot.width / 2, plot.y + plot.height / 2);
    const middle = await app.number('Mission clock');
    assert.ok(Math.abs(middle - time / 2) < time * 0.05, `${middle} s of ${time} s`);
    report.runs.push({ range, cause, time, collisions, ...frames });
  }

  await stage('Optimize');
  assert.equal(await page.locator('.runs > li').count(), 3);
  await page.locator('.runs > li').nth(1).locator('.run-open').click();
  await page.locator('.runs > li').nth(2).getByRole('button', { name: 'Compare' }).click();
  assert.match(await page.locator('.dock.right').innerText(), /0\.3 m → 0\.6 m/);

  for (const [i, name] of STAGES.entries()) {
    await stage(name);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${OUT}/stage-${i + 1}-${name.toLowerCase()}.png` });
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    assert.equal(wide, false, `${name} is wider than the window`);
  }
  await app.close();
  report.passed = true;

  console.log(JSON.stringify(report, null, 2));
  if (!report.hardwareRendering) {
    console.log(
      'WARNING: the graphics card is not used. Turn on graphics acceleration in the browser.',
    );
  }
});
