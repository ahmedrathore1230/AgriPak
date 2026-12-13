import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

export async function verifyPlanning(api,provider,token,user) {
  const vite = await createServer({
    root:fileURLToPath(new URL('../../frontend/',import.meta.url)),
    logLevel:'error',server:{host:'127.0.0.1',port:0,hmr:false},
    define:{
      'import.meta.env.VITE_API_BASE_URL':JSON.stringify(api + '/api'),
      'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(provider),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY':JSON.stringify('fixture'),
    },
  });
  await vite.listen();
  let browser;
  try {
    browser = await chromium.launch({channel:'msedge',headless:true});
    const page = await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
    page.setDefaultTimeout(10000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route(provider + '/auth/v1/**', route => route.fulfill({json:{
      access_token:token, expires_in:3600, expires_at:Math.floor(Date.now()/1000)+3600, refresh_token:'isolated-token',
      token_type:'bearer', user:{...user,aud:'authenticated',app_metadata:{}},
    }}));
    await page.goto('http://127.0.0.1:' + vite.httpServer.address().port + '/dashboard/crops');
    await page.getByLabel('Email address').fill(user.email);
    await page.getByLabel('Password',{exact:true}).fill('fixture-password');
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await page.getByRole('table',{name:'Crop cycles'}).getByText('Ready to harvest').waitFor();
    await page.getByRole('button',{name:'Seasons',exact:true}).click();
    await page.getByRole('table',{name:'Growing seasons'}).getByText('Rabi',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Crop types',exact:true}).click();
    await page.getByRole('button',{name:'Add crop type'}).click();
    await page.getByLabel('Crop name').fill('Fixture barley');
    await page.getByRole('button',{name:'Save record'}).click();
    await page.getByRole('table',{name:'Crop types'}).getByText('Fixture barley').waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
    await page.getByRole('button',{name:'Open workspace navigation'}).click();
    await page.getByRole('link',{name:'Activity Scheduler',exact:true}).click();
    await page.getByRole('region',{name:'Activity calendar'}).waitFor();
    await page.getByRole('button',{name:'Next month'}).click();
    await page.getByRole('button',{name:'Today'}).click();
    await page.getByRole('button',{name:'List',exact:true}).click();
    await page.getByRole('button',{name:/Overdue/}).click();
    await page.getByText('Fertilizer',{exact:false}).first().waitFor();
    await page.getByRole('button',{name:/Upcoming/}).click();
    await page.getByText('Canal irrigation').waitFor();
    await page.getByRole('button',{name:'Schedule activity'}).click();
    await page.getByLabel('Activity type').selectOption('pesticide');
    await page.getByLabel('Field',{exact:true}).selectOption({label:'Canal field'});
    const cycles = page.getByLabel('Crop cycle (optional)').getByRole('option',{name:/Durum wheat/});
    await cycles.first().waitFor({state:'attached'});
    assert.equal(new Set(await cycles.allTextContents()).size,2);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors,[]);
  } finally { try { await browser?.close(); } finally { await vite.close(); } }
}
