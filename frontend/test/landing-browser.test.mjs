import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

test('local landing media, responsive navigation and playback fallback', { timeout: 60000 }, async t => {
  const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false } });
  await server.listen();
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  t.after(() => browser.close());
  const exceptions = [];
  const externalMedia = [];
  const observe = page => {
    page.on('pageerror', error => exceptions.push(error.message));
    page.on('console', message => { if (message.type() === 'error') exceptions.push(message.text()); });
    page.on('request', request => {
      if (['image','media','font'].includes(request.resourceType()) && !request.url().startsWith(origin + '/')) externalMedia.push(request.url());
    });
  };
  const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const desktop = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  observe(desktop);
  await desktop.goto(origin, { waitUntil: 'domcontentloaded' });
  await desktop.getByRole('heading', { name: /Cultivate smarter.*Grow further/ }).waitFor();
  await desktop.waitForFunction(() => {
    const video = document.querySelector('video');
    return video?.videoWidth > 0 && !video.paused && video.muted && video.loop && video.playsInline;
  }, { timeout: 15000 });
  assert.ok(await noOverflow(desktop));
  await desktop.getByRole('button', { name: 'Pause background video' }).click();
  await desktop.getByRole('button', { name: 'Play background video' }).click();
  if (process.env.AGRIPAK_LANDING_SCREENSHOT) {
    await desktop.locator('.hero .hero-actions').waitFor();
    await desktop.waitForFunction(() => getComputedStyle(document.querySelector('.hero .hero-actions')).opacity === '1');
    await desktop.screenshot({ path: process.env.AGRIPAK_LANDING_SCREENSHOT });
  }
  await desktop.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Farm Vision' }).click();
  await desktop.waitForFunction(() => document.querySelector('.landing-nav').classList.contains('nav-solid'));
  await desktop.getByRole('img', { name: /schematic farm map/i }).waitFor();
  await desktop.locator('#platform').scrollIntoViewIfNeeded();
  await desktop.waitForFunction(() => getComputedStyle(document.querySelector('[data-parallax]')).transform !== 'none');
  await desktop.waitForFunction(() => getComputedStyle(document.querySelector('.management-body')).opacity === '1');
  await desktop.locator('#intelligence').scrollIntoViewIfNeeded();
  const images = await desktop.evaluate(async () => {
    return Promise.all(Array.from({length: 6}, async (_, index) => {
      const image = new Image();
      image.src = '/assets/images/pic' + (index + 1) + '.jpg';
      await image.decode();
      return image.naturalWidth > 0;
    }));
  });
  assert.ok(images.every(Boolean));
  const video = await desktop.request.get(origin + '/assets/videos/videoagri1.mp4', { headers: { Range: 'bytes=0-1023' } });
  assert.equal(video.status(), 206);
  assert.match(video.headers()['content-type'], /video\/mp4/);
  await desktop.getByRole('navigation', { name: 'Footer' }).getByRole('link', { name: 'Sign in' }).click();
  await desktop.getByRole('heading', { name: 'Welcome back' }).waitFor();
  assert.ok(await desktop.locator('.account-photo').isVisible());
  await desktop.getByRole('link', { name: 'Create an account' }).click();
  await desktop.getByRole('heading', { name: 'Create your account' }).waitFor();
  assert.ok(await noOverflow(desktop));

  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  observe(mobile);
  const mobileVideo = [];
  mobile.on('request', request => { if (request.url().endsWith('.mp4')) mobileVideo.push(request.url()); });
  await mobile.goto(origin);
  assert.equal(await mobile.locator('video').count(), 0);
  await mobile.getByRole('button', { name: 'Open navigation' }).click();
  await mobile.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Features' }).click();
  assert.equal(await mobile.getByRole('button', { name: 'Open navigation' }).getAttribute('aria-expanded'), 'false');
  assert.ok(await noOverflow(mobile));
  assert.deepEqual(mobileVideo, []);

  const reduced = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  observe(reduced);
  await reduced.goto(origin);
  assert.equal(await reduced.locator('video').count(), 0);
  assert.equal(await reduced.locator('[data-parallax]').evaluate(el => getComputedStyle(el).transform), 'none');
  assert.equal(await reduced.locator('.scan-frame i').evaluate(el => getComputedStyle(el).animationName), 'none');

  const failure = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await failure.route('**/videoagri1.mp4', route => route.abort('failed'));
  const failedRequest = failure.waitForEvent('requestfailed', request => request.url().endsWith('videoagri1.mp4'));
  await failure.goto(origin);
  await failedRequest;
  await failure.locator('video').waitFor({ state: 'detached' });
  assert.ok(await failure.locator('.hero-poster').evaluate(el => el.complete && el.naturalWidth > 0));
  assert.deepEqual(externalMedia, []);
  assert.deepEqual(exceptions, []);
});
