import { test, expect } from '@playwright/test';
import { expectNoAxeViolations } from './axe.js';

// The park list opens nearest first (SPEC Flow 2), in the city you're in (Flow 14); A–Z if you say no.
const CRESCENT = { latitude: 27.788453, longitude: -82.641303 };

test.describe('location allowed', () => {
  test.use({ geolocation: CRESCENT, permissions: ['geolocation'], viewport: { width: 412, height: 900 } });
  test('the list sorts itself and the closest park is highlighted; Clear goes back to A–Z for good', async ({ page }) => {
    await page.goto('/st-pete/parks');
    await expect(page).toHaveURL(/\/st-pete\/parks\?(q=&)?lat=27\.788&lng=-82\.641&near=auto$/);
    await expect(page.locator('.result-count')).toContainText('nearest first');
    const first = page.locator('.park-card').first();
    await expect(first).toHaveClass(/is-nearest/);
    await expect(first.locator('h2')).toHaveText('Crescent Lake Park');
    await expect(first.locator('.nearest-tag')).toHaveText('Closest to you');
    await expect(page.locator('.park-card.is-nearest')).toHaveCount(1);
    await page.getByRole('link', { name: 'Clear', exact: true }).click();
    await expect(page).toHaveURL(/\/st-pete\/parks\?sort=az$/);
    await page.waitForTimeout(800);
    await expect(page).toHaveURL(/sort=az$/); // didn't re-sort itself
    await expect(page.locator('.park-card h2').first()).toHaveText('Abercrombie Park');
    await expect(page.locator('.park-card.is-nearest')).toHaveCount(0);
  });

  test('another city\'s list sorting itself moves to the city you\'re in; "Not now" keeps it', async ({ page, context }) => {
    await page.goto('/lakeland/parks');
    await expect(page).toHaveURL(/\/st-pete\/parks\?lat=27\.788&lng=-82\.641$/);
    await expect(page.locator('.park-card h2').first()).toHaveText('Crescent Lake Park');
    await context.addCookies([{ name: 'pp_away', value: 'st-pete', domain: new URL(page.url()).hostname, path: '/' }]);
    await page.goto('/lakeland/parks');
    await expect(page).toHaveURL(/\/lakeland\/parks\?(q=&)?lat=27\.788&lng=-82\.641&near=auto$/);
  });

  test('while it looks, a map with a magnifying glass covers the list and the parks can\'t be tapped', async ({ page }) => {
    await page.addInitScript(() => { navigator.geolocation.getCurrentPosition = () => {}; }); // still looking
    await page.goto('/st-pete/parks');
    await expect(page.locator('.explore-list .finding')).toContainText('Finding the park closest to you…');
    expect(await page.locator('.park-card a').first().evaluate((a) => Boolean(a.closest('[inert]')))).toBe(true);
    await expect(page.locator('#near-me-status')).toHaveText('Finding the park closest to you…'); // still said to screen readers
    await expectNoAxeViolations(page);
  });

  test('a search or filter is never re-sorted on its own', async ({ page }) => {
    await page.goto('/st-pete/parks?q=lake');
    await page.waitForTimeout(800);
    await expect(page).toHaveURL(/\?q=lake$/);
  });
});

test('location denied: the full A–Z list, and the site doesn’t ask again', async ({ page }) => {
  await page.goto('/st-pete/parks');
  await page.waitForTimeout(800);
  await expect(page).toHaveURL(/\/st-pete\/parks$/);
  await expect(page.locator('.park-card h2').first()).toHaveText('Abercrombie Park');
  await expect(page.locator('#near-me-status')).toHaveText(''); // no scolding on load
  await expect(page.locator('.finding')).toHaveCount(0);
  expect(await page.locator('.park-card a').first().evaluate((a) => Boolean(a.closest('[inert]')))).toBe(false);
  expect(await page.evaluate(() => localStorage.getItem('pp-near-no'))).toBe('1');
});
