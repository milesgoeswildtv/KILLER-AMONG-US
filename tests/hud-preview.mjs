import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { test } from 'node:test';
import { chromium } from 'playwright';

const base = process.env.KAU_HUD_URL ?? 'http://127.0.0.1:3017';
const output = process.env.KAU_ARTIFACTS ?? 'artifacts/hud';
const launch = () => chromium.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

test('Lockdown HUD state matrix and private interactions', { timeout: 135_000 }, async t => {
  const browser = await launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1000, height: 780 }, reducedMotion: 'reduce' });
  const errors = [];
  page.setDefaultTimeout(8000);
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/generated/*scene.js', route => route.abort());
  const go = async state => {
    await page.goto(base + '/?capture&state=' + state);
    await page.locator('.lkd-core').waitFor();
    assert.ok(!(await page.locator('.lkd-core').innerText()).includes('null'));
  };
  const matrix = {
    survivor: 'Healthy', injured: 'Injured', down: 'Down', 'knocked-out': 'Knocked out',
    revivable: 'Revivable', reviving: 'Reviving', 'last-chance': 'Last chance', dead: 'Dead', escaped: 'Escaped',
  };
  for (const [state, label] of Object.entries(matrix)) {
    await go(state);
    assert.equal(await page.locator('.lkd-health strong').innerText(), label);
    if (state === 'down') {
      assert.equal(await page.locator('.lkd-mp-number').innerText(), '5 / 5');
      assert.ok(await page.locator('.lkd-health time').innerText());
    }
  }
  await go('hidden-killer');
  assert.equal(await page.locator('.lkd-restricted').isVisible(), true);
  assert.equal(await page.getByRole('button', { name: 'Attack ability' }).count(), 0);
  assert.equal(await page.locator('.lkd-shell').getAttribute('data-phase'), 'neutral');

  await go('identification-window');
  assert.equal(await page.locator('.lkd-secondary-clock .lkd-caption').textContent(), 'Identification window');
  await go('survivor-lockdown');
  assert.equal(await page.locator('.lkd-shell').getAttribute('data-phase'), 'survivor');
  await go('killer-lockdown');
  assert.equal(await page.locator('.lkd-shell').getAttribute('data-phase'), 'killer');
  await page.getByRole('button', { name: 'Attack ability' }).click();
  assert.match(await page.locator('dialog').innerText(), /Healthy Survivors cannot be directly attacked/);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('dialog').isVisible(), false);
  await go('final-minute');
  assert.equal(await page.locator('.lkd-warning').isVisible(), true);
  await go('lockout');
  assert.match((await page.locator('.lkd-phase').textContent()).toLowerCase(), /løckøut/);

  for (const state of ['terminal', 'killer-terminal']) {
    await go(state);
    await page.locator('.lkd-prompt').getByRole('button', { name: /Identification terminal/ }).click();
    assert.equal(await page.getByRole('dialog', { name: 'Confidential identification' }).count(), 1);
    const target = await page.locator('dialog select option').nth(1).getAttribute('value');
    await page.getByLabel('Suspect', { exact: true }).selectOption(target);
    await page.getByRole('button', { name: 'Submit identification' }).click();
    await page.getByRole('dialog', { name: 'Submission received' }).waitFor();
    assert.equal(await page.locator('.lkd-dialog-body').innerText(), '');
  }

  await go('items');
  assert.equal(await page.locator('.lkd-items .lkd-slot').count(), 4);
  await page.getByRole('button', { name: 'Tilt Juice', exact: true }).click();
  await page.getByRole('button', { name: /Drink Tilt Juice/ }).click();
  await page.locator('[aria-label="20 of 20 movement points"]').waitFor();
  await page.getByRole('button', { name: 'Flashlight', exact: true }).click();
  assert.match(await page.locator('dialog').innerText(), /Beam on/);
  await page.getByRole('button', { name: /Turn off Flashlight/ }).click();
  await page.locator('.lkd-items [data-state="active"]').waitFor({ state: 'detached' });

  await go('statuses');
  const communications = page.locator('.lkd-controls');
  assert.equal(await communications.getByRole('button', { name: 'Walkie', exact: true }).isDisabled(), true);
  assert.equal(await communications.getByRole('button', { name: 'Notes', exact: true }).isDisabled(), true);
  await go('extraction');
  assert.match(await page.locator('.lkd-prompt').innerText(), /Contribute to Escape A/);
  await go('tunnel-release');
  assert.equal(await page.locator('[data-hold-progress]').isVisible(), true);
  await page.getByRole('button', { name: /Cancel emergency release/ }).click();
  await page.locator('[data-hold-progress]').waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
});

test('Lockdown HUD occupies safe viewports with the production 3D board', { timeout: 225_000 }, async t => {
  await mkdir(output, { recursive: true });
  const browser = await launch();
  t.after(() => browser.close());
  const views = [
    ['desktop', 1440, 900, 'survivor'], ['mobile-portrait', 390, 844, 'items'],
    ['mobile-landscape', 844, 390, 'tunnel-closed'], ['revealed-killer', 1440, 900, 'final-minute'],
  ];
  for (const [name, width, height, state] of views) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce',
      isMobile: name.startsWith('mobile'), hasTouch: name.startsWith('mobile') });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + '/?capture&state=' + state);
    await page.locator('canvas[data-board-art="full"]').waitFor({ timeout: 60_000 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth &&
      document.documentElement.scrollHeight <= innerHeight + 1), true);
    for (const locator of ['.lkd-phase', '.lkd-resources', '.board-tools', '.lkd-world summary']) {
      const rect = await page.locator(locator).boundingBox();
      assert.ok(rect.x >= -1 && rect.y >= -1 && rect.x + rect.width <= width + 1 &&
        rect.y + rect.height <= height + 1, locator + ' fits ' + name + ' ' + JSON.stringify(rect));
    }
    if (state === 'tunnel-closed') {
      await page.getByRole('button', { name: /Hold emergency release/ }).click();
      await page.locator('[data-hold-progress]').waitFor();
    }
    await page.screenshot({ path: output + '/' + name + '.png' });
    assert.deepEqual(errors, []);
    await page.close();
  }
});
