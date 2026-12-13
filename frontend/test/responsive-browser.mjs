import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { mkdir } from 'node:fs/promises';

const base = process.env.AGRIPAK_SMOKE_URL ?? 'http://localhost:5173';
const output = process.env.AGRIPAK_SCREENSHOT_DIR;
if (output) await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const errors = new Set();
try {
  for (const [width, height] of [[320,568],[390,844],[430,932],[768,1024],[1024,768],[1366,768],[1920,1080],[2560,1440]]) {
    const touch = width <= 768;
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    page.on('pageerror', error => errors.add(error.name + ': ' + error.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.add(msg.text()); });
    page.on('response', response => {
      if (response.status() >= 400) errors.add('HTTP ' + response.status() + ' ' + new URL(response.url()).pathname);
    });
    page.on('requestfailed', request => {
      if (request.failure()?.errorText !== 'net::ERR_ABORTED') errors.add('Request failed: ' + new URL(request.url()).pathname);
    });
    page.on('request', request => {
      if (['image', 'font', 'media'].includes(request.resourceType()) && new URL(request.url()).origin !== base) {
        errors.add('External decorative resource');
      }
    });
    const problems = [];
    const bounds = async (route, target) => {
      const result = await page.evaluate(selector => {
        const element = document.querySelector(selector);
        const rect = element?.getBoundingClientRect();
        const clips = Array.from(document.querySelectorAll('h1,input,nav a,.hero-actions a')).filter(node => {
          const box = node.getBoundingClientRect();
          return box.width > 0 && (box.left < -2 || box.right > innerWidth + 2);
        }).map(node => node.tagName + ' ' + (node.getAttribute('name') ?? node.textContent.trim().slice(0,35)));
        return { overflow: document.documentElement.scrollWidth > innerWidth + 1, clipped: clips, missing: !rect?.width };
      }, target);
      if (result.overflow || result.clipped.length || result.missing) problems.push(route + ' ' + JSON.stringify(result));
    };
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.locator('.hero h1').waitFor();
    await bounds('homepage', '.hero h1');
    if (width === 320) {
      await page.waitForFunction(() => getComputedStyle(document.querySelector('.hero .hero-actions')).opacity === '1');
      if (!(await page.locator('.hero .hero-actions a').last().evaluate(el => el.getBoundingClientRect().bottom <= innerHeight))) {
        problems.push('Secondary hero action below the initial viewport');
      }
    }
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    if (width <= 950) {
      await page.getByRole('button', { name: 'Open navigation' }).click();
      await nav.getByRole('link', { name: 'Features' }).focus();
      await page.keyboard.press('Escape');
      assert.equal(await page.getByRole('button', { name: 'Open navigation' }).evaluate(el => el === document.activeElement), true);
      await page.getByRole('button', { name: 'Open navigation' }).click();
      await nav.getByRole('link', { name: 'Features' }).click();
      assert.equal(await page.getByRole('button', { name: 'Open navigation' }).getAttribute('aria-expanded'), 'false');
    } else {
      const overlap = await page.evaluate(() => {
        const [brand, nav, actions] = [...document.querySelector('.landing-nav-inner').children].slice(0,3).map(node => node.getBoundingClientRect());
        return brand.right > nav.left || nav.right > actions.left;
      });
      if (overlap) problems.push('desktop navigation overlaps');
      await nav.getByRole('link', { name: 'Features' }).click();
    }
    assert.equal(new URL(page.url()).hash, '#features');
    await page.waitForFunction(() => document.querySelector('.landing-nav').classList.contains('nav-solid'));
    await page.locator('#intelligence').scrollIntoViewIfNeeded();
    await bounds('scrolled homepage', '#intelligence h2');
    if (output && [320,768,1366,1920].includes(width)) {
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
      await page.screenshot({ path: output + '/landing-' + width + '.jpg', type: 'jpeg', quality: 65, scale: 'css' });
    }
    for (const [route, heading] of [
      ['/login','Welcome back'], ['/register','Create your account'],
      ['/forgot-password','Reset your password'], ['/reset-password','Request a new reset link'],
      ['/verify-email','Check your email'], ['/resend-verification','Verify your email'],
    ]) {
      await page.goto(base + route, { waitUntil: 'domcontentloaded' });
      await page.getByRole('heading', { name: heading, exact: true }).waitFor();
      await bounds(route, 'h1');
      if (route === '/register' && output && [320,1366].includes(width)) {
        await page.screenshot({ path: output + '/register-' + width + '.jpg', type: 'jpeg', quality: 65 });
      }
    }
    await page.goto(base + '/dashboard', { waitUntil: 'domcontentloaded' });
    await page.waitForURL('**/login');
    console.log(width + '×' + height, problems.length ? problems.join(' | ') : 'PASS');
    if (problems.length) process.exitCode = 1;
    await page.close();
  }
  assert.deepEqual([...errors], []);
} finally { await browser.close(); }
