// Turbo (docs/native-apps.md, M54): moving around the site swaps pages without full reloads, and
// every page's scripts still run, once per page, however you got there (link, form, back, forward).
import { test, expect } from '@playwright/test';
import { signUp } from './helpers.js';

// Turbo changes the address first and swaps the page when it arrives: wait for the new <body>.
async function swapped(page, action) {
  await page.evaluate(() => { document.body.dataset.old = '1'; });
  await action();
  await page.waitForFunction(() => !document.body.dataset.old);
}

test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.fulfill({ status: 204, body: '' }));
});

test('links, forms and back/forward change pages without reloading, and each page is set up once', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => { if (msg.type() === 'error' && !/Failed to load resource/.test(msg.text())) errors.push(msg.text()); });

  await signUp(page);
  // A full page load resets this; Turbo visits keep it.
  await page.evaluate(() => { window.__stillHere = true; });
  const stillHere = () => page.evaluate(() => window.__stillHere === true);

  // Link: passport → the park list (a search, so it doesn't sort itself by location).
  await page.goto('/st-pete/parks?q=park');
  await page.evaluate(() => { window.__stillHere = true; });
  await expect(page.locator('#map-toggle, #explore-map').first()).toBeAttached(); // explore.js page
  await swapped(page, () => page.locator('.park-card[data-slug="bartlett-park"] a').first().click());
  await expect(page).toHaveURL(/\/st-pete\/parks\/bartlett-park$/);
  expect(await stillHere()).toBe(true);

  // The park page's scripts ran: the photo picker got its one "pick up to 10" line.
  await expect(page.locator('.multi-status')).toHaveCount(1);
  await expect(page.locator('#park-map.leaflet-container')).toBeVisible();

  // Back and forward: still one of each, and the map is drawn again.
  await swapped(page, () => page.goBack());
  await expect(page).toHaveURL(/\/st-pete\/parks\?q=park$/);
  await swapped(page, () => page.goForward());
  await expect(page).toHaveURL(/bartlett-park$/);
  await expect(page.locator('.multi-status')).toHaveCount(1);
  await expect(page.locator('#park-map.leaflet-container')).toBeVisible();
  expect(await stillHere()).toBe(true);

  // Form: stamp on the honor system. The result shows without a full reload.
  await page.locator('#honor').evaluate((d) => { d.open = true; });
  await swapped(page, () => page.getByRole('button', { name: 'Stamp it' }).click());
  await expect(page.locator('.stamp-result')).toBeVisible();
  expect(await stillHere()).toBe(true);

  // To the passport by the main nav: one "look closer" button per badge.
  await swapped(page, () => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Passport', exact: true }).click());
  await expect(page).toHaveURL(/\/passport$/);
  const badges = await page.locator('.badge-grid .badge').count();
  expect(badges).toBeGreaterThan(0);
  await expect(page.locator('.badge-grid .badge-open')).toHaveCount(badges);

  // Leaving with a dialog open takes it down, and the page underneath can scroll again.
  await page.locator('.badge-grid .badge-open').first().click();
  await expect(page.locator('.fx-inspect')).toBeVisible();
  await expect(page.locator('html')).toHaveClass(/fx-locked/);
  await swapped(page, () => page.goBack());
  await expect(page.locator('.fx-inspect')).toHaveCount(0);
  await expect(page.locator('html')).not.toHaveClass(/fx-locked/);
  expect(await stillHere()).toBe(true);

  expect(errors).toEqual([]);
});
