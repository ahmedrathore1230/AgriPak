
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

export async function verifyCopilot(api,provider,token,user,cropPhoto) {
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
    for(const viewport of [{width:1440,height:900},{width:390,height:844}]) {
      const page=await browser.newPage({viewport,reducedMotion:'reduce'});
      const errors=[];
      page.setDefaultTimeout(9000);
      page.on('pageerror',error=>errors.push(error.message));
      await page.route(provider+'/auth/v1/**',route=>route.fulfill({json:{
        access_token:token,expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,
        refresh_token:'fixture-only',token_type:'bearer',user:{...user,aud:'authenticated',app_metadata:{}},
      }}));
      const origin='http://127.0.0.1:'+vite.httpServer.address().port;
      await page.goto(origin+'/dashboard');
      await page.getByLabel('Email address').fill(user.email);
      await page.getByLabel('Password',{exact:true}).fill('fixture-password');
      await page.getByRole('button',{name:'Sign in',exact:true}).click();
      await page.getByRole('heading',{name:'Your workspace'}).waitFor();
      await page.getByRole('button',{name:'Open AgriPak Copilot'}).click();
      const floating=page.getByRole('region',{name:'AgriPak Copilot'});
      const question='How do I plan wheat irrigation? '+viewport.width;
      await floating.getByLabel('Message AgriPak Copilot').fill(question);
      const input=floating.getByLabel('Message AgriPak Copilot');
      await input.press('Shift+Enter');
      assert.ok((await input.inputValue()).endsWith('\n'));
      await input.fill(question);
      await input.press('Enter');
      await floating.getByText(/Check the soil and expected crop demand\./).waitFor();
      await floating.getByRole('link',{name:'Expand to Full Chat'}).click();
      await page.locator('.copilot-transcript').getByText(question,{exact:true}).waitFor();
      await page.getByText(/Check the soil and expected crop demand\./).waitFor();
      assert.equal(await page.getByRole('button',{name:'Open AgriPak Copilot'}).count(),0);
      if(viewport.width===1440) {
        const main=page.locator('.copilot-main');
        const before=(await main.boundingBox()).width;
        await page.getByRole('button',{name:'Collapse conversation history'}).click();
        const expanded=(await main.boundingBox()).width;
        assert.ok(expanded>before);
        await page.getByRole('button',{name:'Collapse sidebar',exact:true}).click();
        assert.ok((await main.boundingBox()).width>expanded);
        await page.getByRole('button',{name:'Expand conversation history'}).click();
        const history=page.locator('.copilot-history-desktop');
        await history.getByLabel('Search conversations').fill(question);
        await history.getByRole('button',{name:question,exact:true}).waitFor();
      } else {
        await page.getByRole('button',{name:'Open conversation history'}).click();
        await page.getByRole('dialog',{name:'Conversation history'}).getByRole('button',{name:'New chat'}).waitFor();
        await page.keyboard.press('Escape');
      }
      const composer=page.getByLabel('Message AgriPak Copilot');
      await composer.fill('Detailed irrigation checklist');
      await composer.press('Enter');
      await page.getByRole('columnheader',{name:'Observation'}).waitFor();
      await page.locator('.copilot-transcript').getByText('External link',{exact:true}).waitFor();
      assert.equal(await page.locator('#fixture-unsafe, .copilot-transcript a[href*="example.invalid"], .copilot-transcript img[src*="example.invalid"]').count(),0);
      const messages=page.locator('.copilot-message-scroll');
      await page.waitForFunction(()=>{
        const node=document.querySelector('.copilot-message-scroll');
        return node.scrollHeight>node.clientHeight && node.scrollTop+node.clientHeight>=node.scrollHeight-6;
      });
      await messages.evaluate(node=>{node.scrollTop=0;});
      await messages.hover();
      await page.mouse.wheel(0,340);
      await page.waitForFunction(()=>document.querySelector('.copilot-message-scroll').scrollTop>0);
      const layout=await page.evaluate(()=>{
        const doc=document.scrollingElement;
        const composer=document.querySelector('.copilot-composer').getBoundingClientRect();
        const header=document.querySelector('.copilot-top').getBoundingClientRect();
        return {scroll:doc.scrollTop,height:doc.scrollHeight,viewport:innerHeight,header:header.top,composer:composer.bottom};
      });
      assert.ok(layout.scroll===0 && layout.height<=layout.viewport && layout.header>=0 && layout.composer<=layout.viewport,JSON.stringify(layout));
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(cropPhoto) {
        const composer=page.locator('.copilot-composer');
        await composer.locator('input[type=file]').setInputFiles({name:'crop-fixture.png',mimeType:'image/png',buffer:cropPhoto});
        await composer.getByRole('img',{name:'crop-fixture.png'}).waitFor();
        await composer.getByRole('button',{name:'Remove crop-fixture.png'}).click();
        await page.getByRole('button',{name:'Disease Analysis',exact:true}).click();
        const disease=page.locator('.crop-workbench');
        await disease.getByLabel('Field',{exact:true}).selectOption({label:'Browser wheat plot'});
        await disease.locator('input[type=file]').setInputFiles({name:'assessment.png',mimeType:'image/png',buffer:cropPhoto});
        await disease.getByRole('img',{name:'assessment.png'}).waitFor();
        if(viewport.width===1440) {
          await disease.getByRole('button',{name:'Analyze Crop'}).click();
          await disease.getByRole('heading',{name:'Crop photo assessment'}).waitFor();
          await disease.locator('.crop-history button').first().click();
        }
        await page.getByRole('button',{name:'Yield Prediction',exact:true}).click();
        const prediction=page.locator('.crop-workbench');
        await prediction.getByLabel('Field',{exact:true}).selectOption({label:'Browser wheat plot'});
        await prediction.getByLabel('Crop cycle',{exact:true}).selectOption({label:'Wheat · Browser season'});
        await prediction.getByLabel('Assumed yield per acre').fill('400');
        await prediction.getByRole('button',{name:'Generate Prediction'}).click();
        const production=prediction.locator('figure').filter({has:page.getByText('Observed and estimated production',{exact:true})});
        await production.locator('.recharts-bar-rectangle').first().hover();
        await production.locator('.recharts-tooltip-wrapper').waitFor({state:'visible'});
        await prediction.locator('.crop-history button').first().click();
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      }
      if(viewport.width===1440) {
        for(const [route,heading] of [['weather','Weather'],['finances','Finances']]) {
          await page.goto(origin+'/dashboard/'+route);
          await page.getByRole('heading',{name:heading,exact:true}).waitFor();
          await page.getByRole('button',{name:'Open AgriPak Copilot'}).waitFor();
          assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        }
      }
      assert.deepEqual(errors,[]);
      await page.close();
    }
  } finally {try{await browser?.close();}finally{await vite.close();}}
}
