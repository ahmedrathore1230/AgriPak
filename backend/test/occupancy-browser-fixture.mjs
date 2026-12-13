import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

export async function verifyOccupancyMap(api, provider, token, user) {
  const vite = await createServer({
    root: fileURLToPath(new URL('../../frontend/', import.meta.url)),
    logLevel:'error', server:{host:'127.0.0.1',port:0,hmr:false},
    define: {
      'import.meta.env.VITE_API_BASE_URL': JSON.stringify(api + '/api'),
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(provider),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify('fixture-only'),
    },
  });
  await vite.listen();
  let browser;
  try {
    browser = await chromium.launch({channel:'msedge', headless:true,
      args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
    const page = await browser.newPage({viewport:{width:1440,height:900}, reducedMotion:'reduce'});
    page.setDefaultTimeout(12000);
    let lastView;
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.pathname === '/api/field-occupancy') lastView = url.searchParams;
    });
    const tile = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aH1sAAAAASUVORK5CYII=', 'base64');
    await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({contentType:'image/png',body:tile}));
    await page.route(provider + '/auth/v1/**', route => route.fulfill({json:{
      access_token:token, expires_in:3600, expires_at:Math.floor(Date.now()/1000)+3600,
      refresh_token:'isolated-refresh-token', token_type:'bearer', user:{...user,aud:'authenticated',app_metadata:{}},
    }}));
    await page.goto('http://127.0.0.1:' + vite.httpServer.address().port + '/dashboard/farm-vision');
    await page.getByRole('textbox',{name:'Email address'}).fill(user.email);
    await page.getByLabel('Password',{exact:true}).fill('fixture-only-pass');
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    const focused = page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname === '/api/field-occupancy' && Number(url.searchParams.get('west')) > 69.9 &&
        Number(url.searchParams.get('east')) < 70.1;
    });
    await page.getByRole('button',{name:/Legacy A/}).click();
    await focused;
    await page.locator('.vision-claim-label').getByText('Fixture Farm B').first().waitFor();
    await page.getByText(/saved claim overlaps/).waitFor();
    await page.getByRole('button',{name:'Edit boundary'}).click();
    await page.getByRole('alert').getByText(/Fixture Farm B/).waitFor();
    assert.equal(await page.getByRole('button',{name:'Save field'}).isEnabled(),false);
    await page.getByRole('button',{name:'Cancel',exact:true}).click();

    await page.getByRole('button',{name:'Draw field'}).click();
    const rect = await page.locator('.maplibregl-canvas').boundingBox();
    const click = (x,y) => page.mouse.click(rect.x + x * rect.width, rect.y + y * rect.height, {delay:60});
    await click(.44,.44);
    await click(.56,.44);
    await click(.56,.56);
    await page.getByRole('alert').getByText(/overlaps land registered/).waitFor();
    await click(.44,.56);
    await click(.44,.44);
    await page.getByLabel('Field name').fill('Blocked fixture draft');
    await page.getByRole('alert').getByText(/Fixture Farm B/).waitFor();
    assert.equal(await page.getByRole('button',{name:'Save field'}).isEnabled(),false);
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    const center = view => [
      (Number(view.get('east')) + Number(view.get('west'))) / 2,
      (Number(view.get('north')) + Number(view.get('south'))) / 2,
    ];
    const before = center(lastView);
    await page.getByRole('combobox',{name:'Select farm'}).selectOption({label:'Fixture Farm B'});
    await page.locator('.vision-claim-label').getByText('Fixture Farm A').first().waitFor();
    await page.locator('.vision-claim-label.selected-farm').getByText('Fixture Farm B').first().waitFor();
    const after = center(lastView);
    assert.ok(Math.hypot(before[0] - after[0], before[1] - after[1]) < .003,
      'The farm selector must preserve the map center.');
    await page.setViewportSize({width:390,height:844});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  } finally { try { await browser?.close(); } finally { await vite.close(); } }
}
