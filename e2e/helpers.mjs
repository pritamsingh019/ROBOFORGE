// Drives the production build (dist/) in Chromium. Every file starts its own
// server on a free port, so the files can run at the same time.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before } from 'node:test';
import { preview } from 'vite';

// `require` also finds a globally installed Playwright.
const { chromium } = createRequire(import.meta.url)('playwright');

let server, browser, origin;

before(async () => {
  server = await preview({ preview: { port: 4300, host: '127.0.0.1' }, logLevel: 'error' });
  origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({
    // Windows always has Edge, so nothing needs to be downloaded there.
    channel: process.platform === 'win32' ? 'msedge' : undefined,
    headless: !process.env.HEADED,
    args: ['--start-maximized'],
  });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

/** Opens the app in a fresh profile, filling the real window if `width` is null. Page errors and requests to other hosts fail the test. */
export async function openApp({ width = 1366, height = 768 } = {}) {
  const context = await browser.newContext({
    viewport: width === null ? null : { width, height },
    acceptDownloads: true,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`${m.text()} ${m.location().url}`);
  });
  await context.route(
    (url) => url.protocol.startsWith('http') && url.origin !== origin,
    (route) => {
      problems.push(`External request: ${route.request().url()}`);
      return route.abort();
    },
  );
  // Names the graphics driver and every reset of it in the log, to explain slow or failed runs.
  const started = Date.now();
  let resets = 0;
  await page.exposeFunction('graphicsNote', (note) => {
    if (note === 'webglcontextlost') resets++;
    console.log(`graphics: ${((Date.now() - started) / 1000).toFixed(1)} s ${note}`);
  });
  await page.addInitScript(() => {
    for (const name of ['webglcontextlost', 'webglcontextrestored'])
      document.addEventListener(name, () => window.graphicsNote(name), true);
  });
  await page.goto(origin);

  const button = (name) => page.getByRole('button', { name, exact: true });
  const app = {
    page,
    context,
    button,
    stage: (name) =>
      page.getByRole('navigation').getByRole('button', { name, exact: true }).click(),
    part: (name) => page.getByRole('tab', { name, exact: true }).click(),
    async set(label, value) {
      const field = page.getByRole('textbox', { name: label, exact: true });
      await field.fill(String(value));
      await field.press('Enter');
    },
    /** Text of the value beside a label in any definition list. */
    row: (label) =>
      page
        .locator('dl.rows > div')
        .filter({ has: page.locator('dt', { hasText: new RegExp(`^${escape(label)}$`) }) })
        .locator('dd')
        .first()
        .innerText(),
    number: async (label) => parseFloat(await app.row(label)),
    /** Runs the draft at 8× and returns the verdict text. */
    async run(start = 'Run experiment') {
      await button(start).click();
      await button('8×').click();
      const verdict = page.locator('.verdict');
      await verdict.waitFor({ timeout: 60_000 });
      return verdict.innerText();
    },
    async close() {
      // The browser may reset the graphics driver itself. Three.js then reports every shader it was
      // compiling with an empty log. A shader that is really broken has a log, and still fails.
      const interrupted = (p) =>
        resets > 0 && /VALIDATE_STATUS false[\s\S]*Info Log:\s+\S*$/.test(p);
      assert.deepEqual(
        problems.filter((p) => !interrupted(p)),
        [],
      );
      const lost = await page.locator('.viewport canvas').evaluate((c) => {
        return c.getContext('webgl2').isContextLost();
      });
      assert.equal(lost, false, 'The 3D view did not recover');
      await context.close();
    },
  };
  return app;
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
