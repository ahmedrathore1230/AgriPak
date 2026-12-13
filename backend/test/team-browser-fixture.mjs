import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';
import {createServer} from 'vite';

export async function verifyTeamBrowser(api,provider,accounts) {
  const vite=await createServer({root:fileURLToPath(new URL('../../frontend/',import.meta.url)),logLevel:'error',
    server:{host:'127.0.0.1',port:0,hmr:false},define:{
      'import.meta.env.VITE_API_BASE_URL':JSON.stringify(api+'/api'),
      'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(provider),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY':JSON.stringify('fixture'),
    }});
  await vite.listen();
  let browser;
  try {
    browser=await chromium.launch({channel:'msedge',headless:true});
    const origin='http://127.0.0.1:'+vite.httpServer.address().port;
    for(const viewport of [{width:1440,height:900},{width:390,height:844}])for(const [index,actor] of accounts.entries()) {
      const page=await browser.newPage({viewport,reducedMotion:'reduce'});
      await page.route(provider+'/auth/v1/**',route=>route.fulfill({json:{
        access_token:actor.token,expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,
        refresh_token:'fixture-only',token_type:'bearer',user:{...actor.user,aud:'authenticated',app_metadata:{}},
      }}));
      await page.goto(origin+'/dashboard/team');
      await page.getByLabel('Email address').fill(actor.user.email);
      await page.getByLabel('Password',{exact:true}).fill('fixture-password');
      await page.getByRole('button',{name:'Sign in',exact:true}).click();
      if(index===0) {
        await page.getByRole('heading',{name:'Team Management'}).waitFor();
        await page.getByRole('button',{name:'Team Members'}).click();
        await page.getByRole('button',{name:'Manage access'}).click();
        await page.getByRole('dialog').getByRole('button',{name:'Save access'}).waitFor();
      } else if(index===1) {
        await page.getByRole('heading',{name:'Access restricted'}).waitFor();
        assert.equal(await page.getByRole('link',{name:'Team Management'}).count(),0);
      } else {
        await page.getByRole('heading',{name:'Pending Approval'}).waitFor();
        await page.getByRole('button',{name:'Check Status'}).waitFor();
        await page.getByRole('button',{name:'Sign Out'}).waitFor();
      }
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await page.close();
    }
  } finally {try{await browser?.close();}finally{await vite.close();}}
}
