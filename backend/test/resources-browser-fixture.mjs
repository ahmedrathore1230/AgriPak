
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

export async function verifyResources(api,provider,token,user,firstFarm,secondFarm) {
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
    for (const viewport of [{width:1366,height:768},{width:390,height:844}]) {
      const page = await browser.newPage({viewport,hasTouch:viewport.width===390,isMobile:viewport.width===390});
      page.setDefaultTimeout(8000);
      const errors = [];
      page.on('pageerror',error=>errors.push(error.message));
      page.on('response',response=>{
        if (response.url().startsWith(api + '/api/') && response.status() >= 400) errors.push(response.status() + ' ' + response.url());
      });
      await page.route(provider + '/auth/v1/**', route => route.fulfill({json:{
        access_token:token,expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,refresh_token:'isolated-token',
        token_type:'bearer',user:{...user,aud:'authenticated',app_metadata:{}},
      }}));
      const client = 'http://127.0.0.1:' + vite.httpServer.address().port;
      async function noOverflow() {
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),'Horizontal overflow on ' + page.url());
      }
      await page.goto(client + '/dashboard/equipment');
      await page.getByLabel('Email address').fill(user.email);
      await page.getByLabel('Password',{exact:true}).fill('fixture-password');
      await page.getByRole('button',{name:'Sign in',exact:true}).click();
      await page.getByRole('heading',{name:'Equipment Management'}).waitFor();
      await page.getByLabel('Select farm').selectOption(firstFarm);
      await page.getByText('Canal tractor',{exact:true}).waitFor();
      if (viewport.width === 1366) {
        await page.getByRole('button',{name:'Add equipment',exact:true}).click();
        await page.getByLabel('Name',{exact:true}).fill('Browser harvester');
        await page.getByLabel('Category',{exact:true}).selectOption('Machinery');
        await page.getByLabel('Subcategory',{exact:true}).selectOption('Heavy Machinery');
        await page.getByRole('button',{name:'Save record'}).click();
        await page.getByText('Browser harvester',{exact:true}).waitFor();
      }
      await page.getByRole('button',{name:'Allocations',exact:true}).click();
      await page.getByText('Canal field',{exact:true}).first().waitFor();
      await noOverflow();

      if (viewport.width === 390) await page.getByRole('button',{name:'Open workspace navigation'}).click();
      await page.getByRole('link',{name:'Workforce Management',exact:true}).click();
      await page.getByText('Field technician',{exact:true}).waitFor();
      await page.getByLabel('Search').fill('Field technician');
      await page.getByRole('button',{name:'Edit',exact:true}).click();
      await page.getByLabel('Specialization',{exact:true}).waitFor();
      await page.getByLabel('CNIC (00000-0000000-0)').waitFor();
      await noOverflow();
      await page.getByRole('button',{name:'Cancel',exact:true}).click();

      if (viewport.width === 390) await page.getByRole('button',{name:'Open workspace navigation'}).click();
      await page.getByRole('link',{name:'Activity Scheduler',exact:true}).click();
      await page.getByRole('button',{name:'List',exact:true}).click();
      await page.getByRole('button',{name:'Resources',exact:true}).click();
      await page.getByRole('link',{name:'Inventory consumption',exact:true}).click();
      await page.getByRole('heading',{name:'Inventory Management'}).waitFor();
      await page.getByText('Wheat seed',{exact:true}).waitFor();
      await page.getByRole('button',{name:'Record consumption',exact:true}).click();
      await page.getByRole('dialog').getByLabel('Completed activity').waitFor();
      await noOverflow();
      await page.getByRole('button',{name:'Cancel',exact:true}).click();
      await page.getByRole('button',{name:'Consumable Stock',exact:true}).click();
      await page.getByRole('button',{name:'Equipment Assets',exact:true}).click();
      await page.getByRole('region',{name:'Equipment Assets'}).getByText('Browser harvester',{exact:true}).waitFor();
      await page.getByRole('button',{name:'Consumable Stock',exact:true}).click();
      await page.getByRole('region',{name:'Resource catalog'}).getByText('Low stock',{exact:true}).waitFor();
      for (const [route,secondName,firstName] of [
        ['inventory','Separate stock','Wheat seed'],['workforce','Separate worker','Field technician'],['equipment','Separate tractor','Canal tractor'],
      ]) {
        await page.goto(client + '/dashboard/' + route);
        const selector = page.getByLabel('Select farm');
        await selector.selectOption(secondFarm);
        await page.getByText(secondName,{exact:true}).waitFor();
        assert.equal(await page.getByText(firstName,{exact:true}).count(),0);
        await selector.selectOption(firstFarm);
        await page.getByText(firstName,{exact:true}).waitFor();
        assert.equal(await page.getByText(secondName,{exact:true}).count(),0);
      }
      assert.deepEqual(errors,[]);
      await page.goto(client + '/dashboard/requests');
      await page.getByRole('heading',{name:'Revised canal plan'}).waitFor();
      await page.getByRole('button',{name:'New request',exact:true}).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('button',{name:'Add item',exact:true}).click();
      const next = dialog.getByRole('group',{name:'Item 2',exact:true});
      await next.getByLabel('Resource category').selectOption('supplies');
      await next.getByLabel('Type',{exact:true}).selectOption('seed');
      await next.getByLabel('Item name').selectOption({label:'Wheat seed'});
      await noOverflow();
      assert.deepEqual(errors,[]);
      await page.goto(client + '/dashboard/harvest');
      await page.getByRole('heading',{name:'Harvest & Production'}).waitFor();
      await page.getByRole('button',{name:'Details',exact:true}).click();
      await page.getByRole('dialog').getByText('Fixture mill',{exact:true}).first().waitFor();
      await page.goto(client + '/dashboard/finances');
      await page.getByRole('heading',{name:'Operating and balance summary'}).waitFor();
      await page.getByRole('button',{name:'Field Analysis',exact:true}).click();
      await page.getByLabel('Field',{exact:true}).selectOption({label:'Canal field'});
      await page.getByRole('heading',{name:/Canal field ·/}).waitFor();
      await page.getByLabel('Field',{exact:true}).selectOption('');
      await page.getByRole('button',{name:'Resource Analytics',exact:true}).click();
      await page.getByRole('heading',{name:'Revenue and expenditure over time (PKR)',exact:true}).waitFor();
      await page.getByRole('button',{name:'Loans & Liabilities',exact:true}).click();
      await page.getByRole('button',{name:'Repayment schedule'}).click();
      await page.getByRole('dialog').getByText(/Paid PKR 400 principal/).waitFor();
      await noOverflow();
      assert.deepEqual(errors,[]);
      await page.close();
    }
  } finally { try { await browser?.close(); } finally { await vite.close(); } }
}
