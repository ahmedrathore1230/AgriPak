
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

export async function verifyWeather(api,provider,token,user,firstFarm,secondFarm) {
  const cacheDir=await mkdtemp(join(tmpdir(),'agripak-weather-vite-'));
  const vite=await createServer({root:fileURLToPath(new URL('../../frontend/',import.meta.url)),logLevel:'error',cacheDir,
    server:{host:'127.0.0.1',port:0,hmr:false},define:{
      'import.meta.env.VITE_API_BASE_URL':JSON.stringify(api+'/api'),
      'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(provider),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY':JSON.stringify('fixture'),
    }});
  await vite.listen();
  let browser;
  try {
    browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
    for(const viewport of [{width:1366,height:768},{width:390,height:844}]) {
      const page=await browser.newPage({viewport,reducedMotion:viewport.width===390?'reduce':'no-preference'});
      page.setDefaultTimeout(10000);
      const errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      await page.route(provider+'/auth/v1/**',route=>route.fulfill({json:{
        access_token:token,expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,
        refresh_token:'fixture-only',token_type:'bearer',user:{...user,aud:'authenticated',app_metadata:{}},
      }}));
      await page.route('https://tile.openstreetmap.org/**',route=>route.abort());
      await page.goto('http://127.0.0.1:'+vite.httpServer.address().port+'/dashboard/weather');
      await page.getByLabel('Email address').fill(user.email);
      await page.getByLabel('Password',{exact:true}).fill('fixture-password');
      await page.getByRole('button',{name:'Sign in',exact:true}).click();
      await page.getByRole('heading',{name:'Farm weather map'}).waitFor();
      const farm=page.getByLabel('Select farm');
      await farm.selectOption(firstFarm);
      const location=page.getByLabel('Weather location');
      await location.selectOption({label:'Canal weather field'});
      await page.getByText('Saved forecast · provider unavailable or delayed',{exact:false}).waitFor();
      await page.getByRole('button',{name:'+3 hours',exact:true}).click();
      await page.getByText('Forecast rain · Model visualization',{exact:false}).waitFor();
      await page.getByRole('button',{name:'Overlays on'}).click();
      await page.getByText('Weather overlay inactive · Model visualization',{exact:false}).waitFor();
      await location.selectOption({label:'Orchard weather field'});
      await page.getByText(/Fixture farm · Orchard weather field/).waitFor();
      await page.getByRole('heading',{name:'Air temperature',exact:true}).waitFor();
      await farm.selectOption(secondFarm);
      await page.getByText(/Fixture farm · Foreign weather field/).waitFor();
      assert.equal(await page.getByText(/Fixture farm · Orchard weather field/).count(),0);
      await farm.selectOption(firstFarm);
      await page.getByText(/Fixture farm · Canal weather field/).waitFor();
      await page.getByRole('button',{name:/Notifications/}).click();
      const dialog=page.getByRole('dialog',{name:'Notifications'});
      await dialog.getByText('Forecast rain',{exact:true}).waitFor();
      await dialog.getByRole('button',{name:'Mark read',exact:true}).first().click();
      await dialog.getByRole('button',{name:'Mark unread',exact:true}).first().waitFor();
      await dialog.getByRole('link',{name:'View activity',exact:true}).first().click();
      await page.getByRole('heading',{name:'Linked activity',exact:true}).waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.deepEqual(errors,[]);
      await page.close();
    }
  } finally {try{await browser?.close();}finally{try{await vite.close();}finally{await rm(cacheDir,{recursive:true,force:true});}}}
}
