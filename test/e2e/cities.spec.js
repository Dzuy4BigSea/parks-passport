// Multi-city (SPEC Flow 14): Westminster, CA alongside St. Pete.
import { test, expect } from '@playwright/test';
import { expectNoAxeViolations } from './axe.js';
import { signUp, freshPage } from './helpers.js';

const AT_SIGLER = { latitude: 33.757335, longitude: -118.002137, accuracy: 15 };

test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.fulfill({ status: 204, body: '' }));
});

test('Westminster pages: landing, parks and a park, axe clean and no sideways scroll at 375 px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  for (const [url, heading] of [['/westminster', 'Your passport to Westminster parks'], ['/westminster/parks', 'Westminster parks'], ['/westminster/parks/sigler-park', 'Sigler Park']]) {
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
    await expectNoAxeViolations(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await page.goto('/westminster');
  await page.getByRole('link', { name: 'St. Petersburg', exact: true }).click();
  await expect(page).toHaveURL(/\/st-pete$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your passport to St. Pete parks');
});

test('Florida State Parks: 166 parks, the list and a park page are axe clean with no sideways scroll at 375 px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  for (const [url, heading] of [['/florida-state-parks', 'Your passport to Florida state parks'], ['/florida-state-parks/parks', 'Florida state parks'],
    ['/florida-state-parks/parks/ichetucknee-springs-state-park', 'Ichetucknee Springs State Park']]) {
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
    await expectNoAxeViolations(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await page.goto('/florida-state-parks/parks');
  await expect(page.locator('.result-count')).toHaveText('166 parks');
});

test('Tampa: the landing page, 135 parks and a park page are axe clean with no sideways scroll at 375 px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  for (const [url, heading] of [['/tampa', 'Your passport to Tampa parks'], ['/tampa/parks', 'Tampa parks'],
    ['/tampa/parks/curtis-hixon-waterfront-park', 'Curtis Hixon Waterfront Park']]) {
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
    await expectNoAxeViolations(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await expect(page.locator('.park-manager')).toHaveText('Managed by the City of Tampa');
  await page.goto('/tampa/parks');
  await expect(page.locator('.result-count')).toHaveText('135 parks');
});

test('Lakeland: the landing page, 63 parks and a park page are axe clean at 375 px; a closure from the City\'s data shows', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  for (const [url, heading] of [['/lakeland', 'Your passport to Lakeland parks'], ['/lakeland/parks', 'Lakeland parks'],
    ['/lakeland/parks/barnett-family-park', 'Barnett Family Park']]) {
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
    await expectNoAxeViolations(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await expect(page.locator('.closure-note')).toContainText('Playgrounds closed for refurbishment.');
  await page.goto('/lakeland/parks');
  await expect(page.locator('.result-count')).toHaveText('63 parks');
});

test('Gulf Beaches: the landing page, 71 parks and a park page are axe clean at 375 px; each park names its town', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  for (const [url, heading] of [['/gulf-beaches', 'Your passport to Gulf Beaches parks'], ['/gulf-beaches/parks', 'Gulf Beaches parks'],
    ['/gulf-beaches/parks/upham-beach-park', 'Upham Beach Park']]) {
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
    await expectNoAxeViolations(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await expect(page.locator('.park-manager')).toHaveText('Managed by the City of St. Pete Beach');
  await page.goto('/gulf-beaches/parks');
  await expect(page.locator('.result-count')).toHaveText('71 parks');
});

for (const [key, name, count, park, parkName] of [
  ['largo', 'Largo', 16, 'largo-central-park', 'Largo Central Park'],
  ['pinellas-park', 'Pinellas Park', 16, 'freedom-lake-park', 'Freedom Lake Park'],
  ['seminole', 'Seminole', 4, 'blossom-lake-park', 'Blossom Lake Park'],
  ['safety-harbor', 'Safety Harbor', 11, 'veterans-memorial-park-and-marina', 'Veterans Memorial Park & Marina'],
]) {
  test(`${name}: the landing page, ${count} parks and a park page are axe clean at 375 px; the City runs them`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    for (const [url, heading] of [[`/${key}`, `Your passport to ${name} parks`], [`/${key}/parks?sort=az`, `${name} parks`], [`/${key}/parks/${park}`, parkName]]) {
      await page.goto(url);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
      await expectNoAxeViolations(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
    await expect(page.locator('.park-manager')).toHaveText(`Managed by the City of ${name}`);
    await page.goto(`/${key}/parks?sort=az`);
    await expect(page.locator('.result-count')).toHaveText(`${count} parks`);
  });
}

test('Buncombe County: its pack and a county park inside Asheville say who runs them; axe clean at 375 px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/buncombe/parks');
  await expect(page.locator('.result-count')).toHaveText('8 parks');
  await expectNoAxeViolations(page);
  await page.goto('/buncombe/parks/north-buncombe-park');
  await expect(page.locator('.park-manager')).toHaveText('Managed by Buncombe County');
  await page.goto('/asheville/parks/lake-julian-park');
  await expect(page.locator('.park-manager')).toHaveText('Managed by Buncombe County');
  await expectNoAxeViolations(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test.describe('at Sigler Park', () => {
  test.use({ geolocation: AT_SIGLER, permissions: ['geolocation'] });

  test('a member stamps a Westminster park by GPS; the passport shows tabs only for cities with stamps', async ({ page }) => {
    await signUp(page);
    await page.goto('/westminster/parks/sigler-park');
    await page.getByRole('button', { name: 'Check in here' }).click();
    await expect(page).toHaveURL(/\/westminster\/parks\/sigler-park\?stamped=\d+$/);
    await expect(page.locator('.stamp-result')).toContainText('Stamped! +15 points');
    await page.goto('/passport');
    await expect(page).toHaveURL(/\/westminster\/passport$/);
    await expect(page.locator('.passport-count')).toHaveText('1 of 25 parks stamped');
    // Only one city stamped: no tabs.
    const tabs = page.getByRole('navigation', { name: 'Cities in this passport' });
    await expect(tabs).toHaveCount(0);
    // Looking at another city's passport: that city and the stamped one.
    await page.goto('/st-pete/passport');
    await expect(page.locator('.passport-count')).toHaveText('0 of 111 parks stamped');
    await expect(tabs.getByRole('link')).toHaveText([/St\. Pete/, /Westminster/]);
    await expect(tabs.getByRole('link', { name: /St\. Pete/ })).toHaveAttribute('aria-current', 'page');
    await tabs.getByRole('link', { name: /Westminster/ }).click();
    await expect(page.locator('.passport-count')).toHaveText('1 of 25 parks stamped');
    await expectNoAxeViolations(page);
  });
});

test('profile photo upload and pal faces: axe clean at 375 px', async ({ page, browser }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 800 });
  const sharp = (await import('sharp')).default;
  const photo = await sharp({ create: { width: 400, height: 300, channels: 3, background: '#e4572e' } }).jpeg().toBuffer();
  await signUp(page, { name: 'Ana Pal' });
  await page.goto('/account');
  await page.getByText('Update pic', { exact: true }).click();
  await page.getByLabel('Choose a profile photo').setInputFiles({ name: 'me.jpg', mimeType: 'image/jpeg', buffer: photo });
  await page.getByRole('button', { name: 'Upload photo' }).click();
  await expect(page.locator('p.notice[role=status]')).toHaveText('Profile photo saved.');
  await expect(page.locator('.announcements')).toContainText('New badge: Say Cheese'); // a surprise (M19)
  await expect(page.locator('#photo img.avatar')).toBeVisible();
  await expectNoAxeViolations(page);
  // Share with pals, invite a friend who stamps a park: Ana sees their face on the card.
  await page.getByLabel('My Park Pals').check();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.goto('/pals');
  const link = await page.locator('#invite-link').inputValue();
  const friend = await freshPage(browser, testInfo);
  await friend.setViewportSize({ width: 375, height: 800 });
  await signUp(friend, { name: 'Ben Pal' });
  await friend.goto(link);
  await friend.getByRole('button', { name: 'Accept and become Park Pals' }).click();
  await friend.goto('/account');
  await friend.getByLabel('My Park Pals').check();
  await friend.getByRole('button', { name: 'Save', exact: true }).click();
  await friend.goto('/westminster/parks/liberty-park');
  await friend.getByText('No GPS? Stamp on the honor system').click();
  await friend.getByRole('button', { name: 'Stamp it' }).click();
  await page.goto('/westminster/parks?pals=1');
  await expect(page.locator('.pal-faces')).toContainText('Ben Pal stamped this');
  await expectNoAxeViolations(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.goto('/westminster/parks/liberty-park');
  await expect(page.locator('.pals-here')).toContainText('Ben Pal stamped this.');
  await expectNoAxeViolations(page);
});

test.describe('in Lakeland (SPEC Flow 14 "Where you are")', () => {
  test.use({ geolocation: { latitude: 28.042, longitude: -81.955, accuracy: 30 }, permissions: ['geolocation'] });

  test('a St. Pete member opening the site lands in Lakeland, nearest park first; a St. Pete link stays put', async ({ page }) => {
    await signUp(page); // signed up in St. Pete: home
    await page.goto('/');
    await expect(page).toHaveURL(/\/\?lat=28\.042&lng=-81\.955$/);
    await expect(page.locator('a[href="/lakeland/parks"]').first()).toBeVisible();
    await expect(page.locator('a[href="/st-pete/parks"]')).toHaveCount(0);
    await expectNoAxeViolations(page);
    // A city's own page never moves by itself, and neither does a link to "/" from inside the site.
    await page.goto('/st-pete');
    await expect(page).toHaveURL(/\/st-pete$/);
    await page.evaluate(() => { const a = document.createElement('a'); a.href = '/'; a.id = 'go-home'; a.textContent = 'home'; document.body.append(a); });
    await page.click('#go-home');
    await page.waitForLoadState('networkidle');
    await expect(page).toHaveURL(/\/$/);
  });
});

test.describe('location not allowed', () => {
  test('opening the site stays put and quietly, and doesn\'t ask again', async ({ page }) => {
    let loads = 0;
    page.on('request', (r) => { if (r.isNavigationRequest()) loads += 1; });
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await expect(page).toHaveURL(/\/$/);
    expect(loads).toBe(1);
    await page.goto('/?city=lakeland');
    await page.waitForLoadState('networkidle');
    await expect(page).toHaveURL(/\?city=lakeland$/);
  });

  test('being asked before (by the park list) doesn\'t stop it trying; only a no does', async ({ page }) => {
    await page.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('pp-near-asked', '1'); sessionStorage.setItem('seeded', '1'); } });
    await page.goto('/');
    await expect.poll(() => page.evaluate(() => localStorage.getItem('pp-near-no'))).toBe('1'); // it asked; the answer was no
    await expect(page).toHaveURL(/\/$/);
  });
});

test('dragging the park map north from Largo lands on Clearwater\'s list, no button to press', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/largo/parks?sort=az');
  const map = page.locator('#explore-map');
  await expect(map.locator('.leaflet-marker-icon').first()).toBeVisible();
  // Marks that only survive if the page never reloads and the map is never rebuilt.
  await page.evaluate(() => { window.__samePage = true; document.querySelector('#explore-map').dataset.kept = '1'; });
  // Drag the map down (north) a few km at a time; due north of St. Pete is Pinellas Park, then Safety Harbor, so start in Largo.
  for (let i = 0; i < 30 && !/\/clearwater\/parks/.test(page.url()); i++) {
    await expect(map.locator('.leaflet-marker-icon').first()).toBeVisible();
    const box = await map.boundingBox();
    const x = box.x + box.width / 2;
    await page.mouse.move(x, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(x, box.y + 300, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(600);
  }
  await expect(page).toHaveURL(/\/clearwater\/parks\?view=[\d.]+,-[\d.]+,\d+$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Clearwater parks');
  await expect(page.locator('.city-suggest')).toHaveCount(0);
  // No reload: the same page and the same live map; only the list, heading and dots changed.
  expect(await page.evaluate(() => window.__samePage === true && document.querySelector('#explore-map').dataset.kept === '1')).toBe(true);
  await expect(page).toHaveTitle(/Clearwater/);
  await expect(page.locator('.brand-city')).toHaveText('Clearwater');
  await expect(page.locator('.explore-bar')).toHaveAttribute('action', '/clearwater/parks');
  await expect(page.locator('#near-me-status')).toHaveText('Now showing Clearwater parks.');
  await expect(page.locator('.park-card h2', { hasText: 'Crest Lake Park' })).toHaveCount(1);
  await expect(map.locator('.xpin:not(.xpin-other)[title^="Crest Lake Park"]')).toHaveCount(1); // now one of the list's own
  await expect(map.locator('.xpin-other[title*="(Largo)"]').first()).toBeAttached(); // and Largo's turned grey
  // The map stays where it was left, and staying put doesn't move the list again.
  await page.waitForTimeout(800);
  await expect(page).toHaveURL(/\/clearwater\/parks\?view=/);
  // Leaving the switched list for a park and coming Back shows the list again, though the explore
  // page's scripts are gone by then (Turbo didn't make that history entry, so it loads in full).
  await page.locator('.park-card a', { hasText: 'Crest Lake Park' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Crest Lake Park');
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Clearwater parks');
  await expect(page).toHaveURL(/\/clearwater\/parks\?view=/);
  // The reloaded list is set up (goBack returns before that load has finished).
  await expect(map.locator('.xpin:not(.xpin-other)[title^="Crest Lake Park"]')).toHaveCount(1);
  // Back goes to Largo's list, and Forward to Clearwater's.
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Largo parks');
  await page.goForward();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Clearwater parks');
});

test('zooming the park map never changes city, and a phone arriving by drag keeps the map where it was', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // A sparse county pack: zooming into its middle (Clearwater) stays on Pinellas County's list.
  await page.goto('/pinellas/parks');
  await expect(page.locator('#explore-map .leaflet-marker-icon').first()).toBeVisible();
  for (let i = 0; i < 3; i++) { await page.getByRole('button', { name: 'Zoom in' }).click(); await page.waitForTimeout(400); }
  await expect(page).toHaveURL(/\/pinellas\/parks$/);
  // Phone: the map opens at the dragged-to spot, not panned to the first card's park.
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/clearwater/parks?view=27.9630,-82.7730,14');
  const map = page.locator('#explore-map');
  await expect(map.locator('.leaflet-marker-icon').first()).toBeVisible();
  await page.waitForTimeout(800);
  const crest = map.locator('.leaflet-marker-icon[title^="Crest Lake Park"]');
  const box = await map.boundingBox();
  const pin = await crest.boundingBox();
  expect(Math.abs(pin.x + pin.width / 2 - (box.x + box.width / 2))).toBeLessThan(40);
  await expect(page).toHaveURL(/\/clearwater\/parks\?view=/);
});

test('St. Pete\'s park map shows the parks of the cities around it too (Clearwater, the beaches), quieter', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/st-pete/parks?sort=az');
  const map = page.locator('#explore-map');
  await expect(map.locator('.xpin-other[title*="(Clearwater)"]').first()).toBeAttached();
  await expect(map.locator('.xpin-other[title*="(Gulf Beaches)"]').first()).toBeAttached();
  expect(await map.locator('.xpin-other[title*="(St. Pete)"]').count()).toBe(0);
  // A pin opens the park in its own city.
  const pin = map.locator('.xpin-other[title^="Crest Lake Park (Clearwater)"]');
  await pin.click({ force: true });
  await expect(map.locator('.leaflet-popup a', { hasText: 'Crest Lake Park' })).toHaveAttribute('href', '/clearwater/parks/crest-lake-park');
});
