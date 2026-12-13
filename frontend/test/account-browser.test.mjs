import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { join } from 'node:path';

test('account pages with isolated Auth and API responses', { timeout: 90000 }, async t => {
  const authOrigin = 'https://agripak-test.invalid';
  const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, strictPort: true, hmr: false },
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(authOrigin),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify('test-only'),
      'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/api'),
    } });
  await server.listen();
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(8000);
  const browserErrors = [];
  const externalMedia = [];
  page.on('pageerror', error => browserErrors.push(error.message));
  page.on('console', message => {
    if (message.type() !== 'error') return;
    const expectedPasswordRejection = message.location().url.startsWith(authOrigin + '/auth/v1/token')
      && message.text().includes('status of 400');
    const expectedResendRejection = message.location().url.startsWith(authOrigin + '/auth/v1/resend')
      && /status of (403|429)/.test(message.text());
    if (!expectedPasswordRejection && !expectedResendRejection) browserErrors.push(message.text());
  });
  page.on('request', request => {
    if (['image', 'media', 'font'].includes(request.resourceType()) && !request.url().startsWith(origin + '/')) {
      externalMedia.push(request.url());
    }
  });
  const email = 'operator@example.invalid';
  let password = randomUUID(), registered = false, verified = false, profile = 'Demo Operator', refreshes = 0, resetRequested = false;
  const resendOutcomes = [429, 403, 200];
  const user = { id: randomUUID(), aud: 'authenticated', role: 'authenticated', email, user_metadata: { full_name: profile }, app_metadata: {}, identities: [] };
  let bearer;
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  function session() {
    const exp = Math.floor(Date.now()/1000) + 3600;
    bearer = [encode({ alg: 'HS256', typ: 'JWT' }), encode({ sub: user.id, aud: user.aud, role: user.role, exp }), encode(randomUUID())].join('.');
    return { access_token: bearer, refresh_token: randomUUID(), token_type: 'bearer', expires_in: 3600, expires_at: exp, user };
  }
  await page.route(authOrigin + '/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const data = request.postDataJSON() ?? {};
    const reply = (body, status = 200) => route.fulfill({ status, json: body });
    if (url.pathname.endsWith('/signup')) {
      registered = data.email === email && data.password === password && data.data?.full_name === profile;
      return reply(user);
    }
    if (url.pathname.endsWith('/resend')) {
      assert.equal(data.email, email);
      assert.equal(data.type, 'signup');
      assert.ok(data.code_challenge);
      const redirect = new URL(url.searchParams.get('redirect_to'));
      assert.equal(redirect.origin, origin);
      assert.equal(redirect.pathname, '/verify-email');
      const result = resendOutcomes.shift();
      if (result === 429) return reply({ error_code: 'over_email_send_rate_limit', msg: 'Email rate limit exceeded' }, result);
      if (result === 403) return reply({ error_code: 'email_address_not_authorized', msg: 'Email address not authorized' }, result);
      return reply({});
    }
    if (url.pathname.endsWith('/verify') && data.token_hash === 'local-email-fixture') {
      verified = true; return reply(session());
    }
    if (url.pathname.endsWith('/verify') && resetRequested && data.token_hash === 'local-recovery-fixture') return reply(session());
    if (url.pathname.endsWith('/token')) {
      if (url.searchParams.get('grant_type') === 'pkce' && data.auth_code === 'fixture-confirmation' && data.code_verifier) {
        verified = true; return reply(session());
      }
      if (url.searchParams.get('grant_type') === 'refresh_token') { refreshes++; return reply(session()); }
      if (registered && verified && data.email === email && data.password === password) return reply(session());
      return reply({ error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400);
    }
    if (url.pathname.endsWith('/logout')) return route.fulfill({ status: 204 });
    if (url.pathname.endsWith('/recover')) { resetRequested = true; return reply({}); }
    if (url.pathname.endsWith('/user')) {
      if (data.password) password = data.password;
      return reply(user);
    }
    return reply({}, 404);
  });
  await page.route(origin + '/api/**', async route => {
    assert.ok(bearer && route.request().headers().authorization === 'Bearer ' + bearer, 'Expected authenticated API request');
    if (route.request().url().endsWith('/fields')) return route.fulfill({ json: [] });
    if (route.request().url().endsWith('/farms')) return route.fulfill({ json: [
      { id: 'farm-one', name: 'Fixture Farm', role: 'owner', district: 'Multan' },
      { id: 'farm-two', name: 'Second Farm', role: 'worker', district: 'Faisalabad' },
    ] });
    if (route.request().method() === 'PATCH') profile = route.request().postDataJSON().displayName;
    return route.fulfill({ json: { id: user.id, email, displayName: profile } });
  });
  await page.goto(origin + '/verify-email?error_code=otp_expired');
  await page.getByRole('heading', { name: 'Verification link unavailable' }).waitFor();
  assert.equal(new URL(page.url()).search, '');
  await page.getByRole('link', { name: 'Request another email' }).click();
  await page.getByLabel('Email address').fill(email);
  const resend = page.getByRole('button', { name: 'Send confirmation email' });
  await resend.click();
  await page.getByRole('alert').getByText(/Wait before requesting another email/).waitFor();
  await resend.click();
  await page.getByRole('alert').getByText(/email provider cannot send/).waitFor();
  await resend.click();
  await page.getByRole('status').getByText(/still needs confirmation/).waitFor();
  await page.getByRole('link', { name: 'Sign in' }).click();
  await page.waitForURL('**/login');
  await page.getByRole('link', { name: 'Create an account' }).click();
  await page.getByLabel('Full name').fill(profile);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('heading', { name: 'Check your email' }).waitFor();
  assert.equal(registered, true);
  await page.goto(origin + '/verify-email?code=fixture-confirmation');
  await page.getByRole('link', { name: 'Open dashboard' }).click();
  await page.getByRole('heading', { name: 'Your workspace' }).waitFor();
  for (const [width, height] of [[320,568],[390,844],[430,932],[768,1024],[1024,768],[1366,768],[1920,1080],[2560,1440]]) {
    await page.setViewportSize({width, height});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Dashboard overflow at ' + width);
    assert.equal(await page.locator('.ws-sidebar').isVisible(), width > 1060);
    assert.equal(await page.getByRole('button', { name: 'Open workspace navigation' }).isVisible(), width <= 1060);
    if (process.env.AGRIPAK_SCREENSHOT_DIR && [320,1366].includes(width)) {
      await page.waitForFunction(() => getComputedStyle(document.querySelector('#workspace-main > div')).opacity === '1');
      await page.screenshot({path: join(process.env.AGRIPAK_SCREENSHOT_DIR, 'dashboard-' + width + '.jpg'), type: 'jpeg', quality: 68});
    }
  }
  await page.setViewportSize({width: 1366, height: 768});
  for (const [label, title] of [
    ['Farm Management','Farm Management'], ['Field Management','Field Management'], ['Crops & Seasons','Crops & Seasons'],
    ['Activity Scheduler','Activity Scheduler'], ['Equipment','Equipment'], ['Workforce','Workforce'],
    ['Inventory','Inventory'], ['Harvest & Production','Harvest & Production'], ['Finances','Finances'],
    ['Weather','Weather'], ['AI Crop Intelligence','AI Crop Intelligence'],
  ]) {
    await page.getByRole('link', { name: label, exact: true }).click();
    await page.getByRole('heading', { name: title, exact: true }).waitFor();
  }
  await page.getByRole('link', {name: 'Overview', exact: true}).click();
  await page.setViewportSize({width: 390, height: 844});
  await page.getByLabel('Select farm').selectOption('farm-two');
  await page.locator('.ws-role').getByText('worker').waitFor();
  await page.getByRole('button', { name: 'Notifications' }).click();
  await page.getByRole('dialog', { name: 'Notifications' }).getByText('Notifications are planned').waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Open workspace navigation' }).click();
  await page.getByRole('dialog', { name: 'Workspace navigation' }).getByRole('link', { name: 'Finances' }).click();
  await page.getByRole('heading', { name: 'Access restricted' }).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.getByLabel('User profile menu').click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL('**/login');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('incorrect-test-value');
  await page.getByRole('button', { name: 'Show password' }).click();
  assert.equal(await page.getByLabel('Password', { exact: true }).getAttribute('type'), 'text');
  await page.getByRole('button', { name: 'Hide password' }).click();
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('alert').waitFor();
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/dashboard/finances');
  await page.getByRole('button', { name: 'Open workspace navigation' }).click();
  await page.getByRole('dialog', { name: 'Workspace navigation' }).getByRole('link', { name: 'Overview' }).click();
  await page.getByRole('heading', { name: 'Your workspace' }).waitFor();
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find(k => k.endsWith('-auth-token'));
    const stored = JSON.parse(localStorage.getItem(key));
    stored.expires_at = Math.floor(Date.now() / 1000) - 1;
    localStorage.setItem(key, JSON.stringify(stored));
  });
  await page.reload();
  await page.getByRole('heading', { name: 'Your workspace' }).waitFor();
  assert.ok(refreshes > 0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  await page.getByRole('link', { name: 'Profile & Settings', exact: true }).click();
  await page.getByLabel('Full name').fill('Updated Operator');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await page.getByText('Profile saved.').waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.getByLabel('User profile menu').click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL('**/login');
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await page.getByRole('heading', { name: 'Reset your password', exact: true }).waitFor();
  await page.getByLabel('Email address').fill(email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await page.getByText(/a reset link is on its way/).waitFor().catch(async error => {
    const alert = await page.getByRole('alert').allTextContents();
    throw new Error(`Recovery feedback missing (fixture request received: ${resetRequested}). ${alert.join(' ')}`, { cause: error });
  });
  await page.goto(origin + '/reset-password?token_hash=local-recovery-fixture&type=recovery');
  const replacement = randomUUID();
  await page.getByLabel('New password', { exact: true }).fill(replacement);
  await page.getByLabel('Confirm new password').fill(replacement);
  await page.getByRole('button', { name: 'Save new password' }).click();
  await page.waitForURL('**/login?reset=done');
  assert.equal(password === replacement, true);
  await page.goto(origin + '/profile');
  await page.waitForURL('**/login');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(browserErrors, []);
  assert.deepEqual(externalMedia, []);
});
