import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

export async function verifyMap(t, { apiUrl, authOrigin, token, user, list }) {
  const vite = await createServer({
    root: fileURLToPath(new URL('../../frontend/', import.meta.url)),
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false },
    define: {
      'import.meta.env.VITE_API_BASE_URL': JSON.stringify(apiUrl + '/api'),
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(authOrigin),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify('fixture-only'),
    },
  });
  await vite.listen();
  t.after(() => vite.close());
  const origin = 'http://127.0.0.1:' + vite.httpServer.address().port;
  const browser = await chromium.launch({ channel: 'msedge', headless: true,
    args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const referrers = new Set();
  let tileFailure = false;
  // This older browser suite uses PGlite. The Phase 5.1 suite exercises real PostGIS.
  const occupancyFixture = json => route => {
    const headers = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'authorization,content-type',
    };
    return route.request().method() === 'OPTIONS' ? route.fulfill({ status: 204, headers }) : route.fulfill({ json, headers });
  };
  await page.route(apiUrl + '/api/field-occupancy**', occupancyFixture({ claims: [], truncated: false }));
  await page.route(apiUrl + '/api/farms/*/occupancy-check', occupancyFixture({ conflicts: [] }));
  await page.route('https://tile.openstreetmap.org/**', async route => {
    referrers.add(route.request().headers().referer);
    if (tileFailure) return route.fulfill({ status: 503 });
    const tile = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aH1sAAAAASUVORK5CYII=', 'base64');
    return route.fulfill({ contentType: 'image/png', body: tile });
  });
  await page.route(authOrigin + '/auth/v1/**', route => route.fulfill({
    json: { access_token: token, expires_in: 3600, expires_at: Math.floor(Date.now()/1000) + 3600,
      refresh_token: 'isolated-refresh-token', token_type: 'bearer', user: { ...user, aud: 'authenticated', app_metadata: {} } },
  }));
  await page.goto(origin + '/dashboard/farm-vision');
  await page.waitForURL('**/login');
  await page.getByRole('textbox', { name: 'Email address' }).fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill('fixture-only-pass');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('link', { name: 'Farm Management', exact: true }).click();
  await page.getByRole('button', { name: 'Create farm' }).click();
  await page.getByLabel('Farm name').fill('Browser test farm');
  await page.getByLabel('District').fill('Multan');
  await page.getByLabel('Province').fill('Punjab');
  await page.getByRole('button', { name: 'Save farm' }).click();
  await page.getByText('Farm created.').waitFor();
  await page.getByRole('link', { name: 'Farm Vision', exact: true }).click();
  await page.getByRole('heading', { name: 'Farm Vision' }).waitFor();
  const canvas = page.locator('.maplibregl-canvas');
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await page.getByRole('button', { name: 'Tilt map' }).click();
  await page.waitForFunction(() => document.querySelector('button[aria-label="Tilt map"]').getAttribute('aria-pressed') === 'true');
  await page.getByRole('button', { name: 'Reset orientation' }).click();
  await page.waitForFunction(() => document.querySelector('button[aria-label="Tilt map"]').getAttribute('aria-pressed') === 'false');
  await page.getByRole('button', { name: 'Draw field' }).click();
  const rect = await canvas.boundingBox();
  const points = [[.38,.39],[.45,.39],[.45,.46],[.38,.46],[.38,.39]];
  for (const [x,y] of points) await page.mouse.click(rect.x + x * rect.width, rect.y + y * rect.height, { delay: 70 });
  await page.getByLabel('Field name').fill('Drawn field');
  const beforeDrag = await page.locator('.record-area strong').textContent();
  await page.mouse.move(rect.x + .38 * rect.width, rect.y + .39 * rect.height);
  await page.mouse.down();
  await page.mouse.move(rect.x + .35 * rect.width, rect.y + .39 * rect.height, { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction(previous => document.querySelector('.record-area strong')?.textContent !== previous, beforeDrag);
  await page.getByLabel('Soil information').fill('Sandy loam');
  await page.getByRole('button', { name: 'Save field' }).click();
  await page.getByText('Field boundary saved.').waitFor();
  const [saved] = await list('Browser test farm');
  assert.equal(saved.boundary.type, 'Polygon');
  assert.ok(saved.areaHa > 0);
  assert.equal(saved.soilNotes, 'Sandy loam');
  assert.ok(referrers.has(origin + '/'), 'Raster tile requests must send only the app origin as Referer');
  await page.getByRole('button', { name: 'Close field details' }).click();
  const mapArea = await canvas.boundingBox();
  await canvas.click({ position: { x: mapArea.width / 2, y: mapArea.height / 2 } });
  await page.getByRole('region', { name: 'Drawn field details' }).waitFor();

  await page.getByRole('button', { name: 'Edit boundary' }).click();
  await page.getByLabel('Soil information').fill('Clay loam');
  await page.getByRole('button', { name: 'Save field' }).click();
  await page.waitForFunction(() => document.querySelector('.vision-details')?.textContent.includes('Clay loam'));
  await page.getByRole('link', { name: 'Field Management', exact: true }).last().click();
  await page.getByRole('table', { name: 'Field records' }).getByText('Drawn field').waitFor();
  await page.getByRole('link', { name: 'Open on map', exact: true }).click();
  await page.getByRole('region', { name: 'Drawn field details' }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.getByRole('button', { name: 'Remove boundary' }).click();
  await page.getByRole('button', { name: 'Save field' }).click();
  await page.getByText('Boundary removed.').waitFor();
  const [manual] = await list('Browser test farm');
  assert.equal(manual.boundary, null);
  await page.getByRole('button', { name: 'Delete field' }).click();
  await page.getByRole('button', { name: 'Confirm deletion' }).click();
  await page.getByText('Field deleted.').waitFor();
  assert.deepEqual(await list('Browser test farm'), []);

  tileFailure = true;
  await page.reload();
  await page.getByRole('alert').getByText(/Basemap tiles are unavailable/).waitFor();
  assert.ok(await page.getByRole('link', { name: '© OpenStreetMap contributors' }).isVisible());
  assert.deepEqual(errors, []);
}
