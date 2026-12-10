// Multi-city (SPEC Flow 14): city packs, city URLs, per-city time zones, city and travel badges,
// the nearest-city suggestion and the admin city bar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { makeApp, client, testClock } from './helpers.js';
import { migrate } from '../../src/db/index.js';
import { seedBadges, seedCities, cityPackKeys, CITIES_DIR } from '../../src/db/seed.js';
import { seedCityPack, cityByKey, listCities, nearestCity, RESERVED_CITY_KEYS, clearThemeCache, citiesByState, cityState } from '../../src/domain/city.js';
import { importParksCsv, PARK_CSV_COLUMNS } from '../../src/domain/csv-import.js';
import { isPublicIp, createGeoIp } from '../../src/lib/geoip.js';
import { inviteTokenFor } from '../../src/domain/pals.js';
import { parseCsv } from '../../src/lib/csv.js';
import { sanitizeSvg } from '../../src/lib/svg-sanitize.js';

const PW = 'correct horse battery';
const SIGLER = { lat: 33.757335, lng: -118.002137 }; // Westminster
const ABERCROMBIE = { lat: 27.8065, lng: -82.75531 }; // St. Pete

function citiesApp(opts = {}) {
  const made = makeApp(opts);
  seedBadges(made.db);
  seedCities(made.db);
  return made;
}

async function member(app, email = 'sam@example.com') {
  const c = client(app);
  await c.post('/signup', { display_name: 'Sam', email, password: PW });
  return c;
}

test('city packs: every pack is valid, keys are free, parks are inside the city, motifs pass the sanitizer', () => {
  const keys = cityPackKeys();
  assert.ok(['st-pete', 'westminster', 'asheville', 'cookeville', 'marple', 'bend', 'indianapolis', 'trinidad', 'clearwater', 'pinellas', 'florida-state-parks', 'tampa', 'buncombe', 'lakeland', 'gulf-beaches', 'largo', 'pinellas-park', 'seminole', 'safety-harbor'].every((k) => keys.includes(k)));
  for (const key of keys) {
    const pack = JSON.parse(fs.readFileSync(path.join(CITIES_DIR, key, 'city.json'), 'utf8'));
    assert.equal(pack.key, key);
    assert.ok(!RESERVED_CITY_KEYS.has(key), key);
    for (const m of pack.motifs) assert.ok(sanitizeSvg(m.svg), `${key}/${m.slug}`);
    // parks.csv and any extra park files (county parks inside the city) must sit inside its bounds.
    const files = fs.readdirSync(path.join(CITIES_DIR, key)).filter((f) => /^([a-z0-9-]+-)?parks\.csv$/.test(f));
    const rows = files.flatMap((f) => parseCsv(fs.readFileSync(path.join(CITIES_DIR, key, f), 'utf8')));
    const b = pack.bounds;
    for (const r of rows.filter((x) => x.lat)) {
      assert.ok(+r.lat >= b.minLat && +r.lat <= b.maxLat && +r.lng >= b.minLng && +r.lng <= b.maxLng, `${key}/${r.slug}`);
    }
  }
  assert.throws(() => seedCityPack(makeApp().db, { key: 'parks', name: 'Nope' }), /already uses/);
  assert.throws(() => seedCityPack(makeApp().db, { key: 'x', name: 'X', time_zone: 'Mars/Olympus' }), /time zone/);
});

test('seedCities loads both cities once; admin theme edits stay, the pack\'s copy and time zone follow the file', () => {
  const { db } = citiesApp();
  const count = (sql, ...a) => db.prepare(sql).pluck().get(...a);
  const wm = cityByKey(db, 'westminster');
  assert.equal(wm.time_zone, 'America/Los_Angeles');
  assert.equal(count('SELECT COUNT(*) FROM parks WHERE city_id = ?', wm.id), 25);
  assert.equal(count('SELECT COUNT(*) FROM parks WHERE city_id = ?', cityByKey(db, 'st-pete').id), 111); // 102 city parks + 7 Pinellas County parks + 2 state parks inside St. Pete
  assert.deepEqual(listCities(db).map((c) => c.key), // by sort
    ['st-pete', 'westminster', 'asheville', 'cookeville', 'marple', 'bend', 'indianapolis', 'trinidad', 'clearwater', 'pinellas', 'florida-state-parks', 'tampa', 'buncombe', 'lakeland', 'gulf-beaches', 'largo', 'pinellas-park', 'seminole', 'safety-harbor']);
  const parksIn = (key) => count('SELECT COUNT(*) FROM parks WHERE city_id = ?', cityByKey(db, key).id);
  assert.deepEqual(['asheville', 'cookeville', 'marple', 'bend', 'indianapolis', 'trinidad', 'clearwater', 'pinellas', 'florida-state-parks', 'tampa', 'buncombe', 'lakeland', 'gulf-beaches', 'largo', 'pinellas-park', 'seminole', 'safety-harbor'].map(parksIn), [77, 10, 10, 75, 166, 10, 88, 12, 166, 135, 8, 63, 71, 16, 16, 4, 11]); // Asheville: 68 + 9 Buncombe County parks; Lakeland: 62 + Bonnet Springs
  // The nearest city is the city of the nearest park (SPEC Flow 14 "Where you are").
  assert.equal(nearestCity(db, { lat: 35.625, lng: -82.553 }).city.key, 'asheville'); // North Asheville
  assert.equal(nearestCity(db, { lat: 35.74, lng: -82.56 }).city.key, 'buncombe'); // North Buncombe
  assert.equal(nearestCity(db, { lat: 27.736, lng: -82.751 }).city.key, 'gulf-beaches'); // Upham Beach
  assert.equal(nearestCity(db, { lat: 27.771, lng: -82.638 }).city.key, 'st-pete'); // downtown St. Pete
  assert.equal(nearestCity(db, { lat: 27.895, lng: -82.849 }).city.key, 'gulf-beaches'); // Indian Rocks Beach
  assert.equal(nearestCity(db, { lat: 27.748, lng: -82.705 }).city.key, 'gulf-beaches'); // Gulfport
  assert.equal(nearestCity(db, { lat: 28.042, lng: -81.955 }).city.key, 'lakeland'); // downtown Lakeland
  assert.equal(nearestCity(db, { lat: 27.915, lng: -82.786 }).city.key, 'largo'); // Largo Central Park
  assert.equal(nearestCity(db, { lat: 27.849, lng: -82.695 }).city.key, 'pinellas-park'); // Sparkle Lake
  assert.equal(nearestCity(db, { lat: 27.830, lng: -82.784 }).city.key, 'seminole'); // Blossom Lake
  assert.equal(nearestCity(db, { lat: 27.990, lng: -82.690 }).city.key, 'safety-harbor'); // downtown Safety Harbor
  assert.equal(nearestCity(db, null), null);
  assert.equal(cityByKey(db, 'indianapolis').time_zone, 'America/Indianapolis');
  db.prepare("UPDATE city_themes SET tagline = 'Edited', copy = '{}' WHERE key = 'westminster'").run();
  const again = seedCities(db);
  assert.ok(again.every((c) => !c.motifs && !c.parks && !c.extraParks && !c.badges));
  const reloaded = cityByKey(db, 'westminster');
  assert.equal(reloaded.tagline, 'Edited');
  assert.equal(reloaded.copy.short, 'Westminster');
  assert.equal(count("SELECT COUNT(*) FROM badges WHERE slug = 'two-cities'"), 1);
});

test('migration 016 keeps every visit, photo and rating, and puts the existing parks in St. Pete', () => {
  const dir = path.join(import.meta.dirname, '..', '..', 'src', 'db', 'migrations');
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.exec('CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql') && x < '016').sort()) {
    db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
    db.prepare('INSERT INTO schema_migrations VALUES (?, ?)').run(f, 'x');
  }
  db.prepare("INSERT INTO city_themes (key, name, active, updated_at) VALUES ('st-pete', 'St. Petersburg', 1, 'x')").run();
  for (const s of ['a-park', 'b-park']) db.prepare("INSERT INTO parks (slug, name, created_at, updated_at) VALUES (?, ?, 'x', 'x')").run(s, s);
  db.prepare("INSERT INTO users (email, display_name, handle, created_at) VALUES ('a@b.c', 'A', 'a', 'x')").run();
  db.prepare("INSERT INTO visits (user_id, park_id, visited_on, visited_at, method, created_at) VALUES (1, 2, '2026-01-02', 'x', 'honor', 'x')").run();
  db.prepare("INSERT INTO photos (user_id, park_id, visit_id, file_key, width, height, visibility, created_at) VALUES (1, 2, 1, 'k', 1, 1, 'private', 'x')").run();
  db.prepare("INSERT INTO ratings (user_id, park_id, stars, visibility, created_at, updated_at) VALUES (1, 2, 4, 'private', 'x', 'x')").run();
  db.prepare("INSERT INTO badges (slug, name, rule_type, kind, created_at) VALUES ('every-park', 'E', 'all_parks', 'known', 'x'), ('first-stamp', 'F', 'parks_count', 'known', 'x')").run();
  migrate(db);
  const one = (sql) => db.prepare(sql).pluck().get();
  assert.equal(one('SELECT COUNT(*) FROM visits') + one('SELECT COUNT(*) FROM photos') + one('SELECT COUNT(*) FROM ratings'), 3);
  assert.equal(one('SELECT p.slug FROM visits v JOIN parks p ON p.id = v.park_id'), 'b-park');
  assert.equal(one("SELECT COUNT(*) FROM parks WHERE city_id = (SELECT id FROM city_themes WHERE key = 'st-pete')"), 2);
  assert.equal(one("SELECT city_id IS NOT NULL FROM badges WHERE slug = 'every-park'"), 1);
  assert.equal(one("SELECT city_id IS NULL FROM badges WHERE slug = 'first-stamp'"), 1);
  assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
  // Slugs are unique per city now, not across cities.
  db.prepare("INSERT INTO city_themes (key, name, active, updated_at) VALUES ('elsewhere', 'Elsewhere', 1, 'x')").run();
  db.prepare("INSERT INTO parks (city_id, slug, name, created_at, updated_at) VALUES (2, 'a-park', 'A', 'x', 'x')").run();
  assert.throws(() => db.prepare("INSERT INTO parks (city_id, slug, name, created_at, updated_at) VALUES (2, 'a-park', 'A', 'x', 'x')").run(), /UNIQUE/);
});

test('city URLs: each city lists its own parks; old URLs redirect; unknown cities and wrong-city slugs are 404', async () => {
  const { app } = citiesApp();
  const c = client(app);
  const wm = await c.get('/westminster/parks');
  assert.equal(wm.statusCode, 200);
  assert.match(wm.body, /<h1>Westminster parks<\/h1>/);
  assert.match(wm.body, /href="\/westminster\/parks\/sigler-park"/);
  assert.doesNotMatch(wm.body, /abercrombie-park/);
  assert.equal((await c.get('/westminster/parks/sigler-park')).statusCode, 200);
  assert.equal((await c.get('/st-pete/parks/sigler-park')).statusCode, 404);
  assert.equal((await c.get('/atlantis/parks')).statusCode, 404);
  assert.equal((await c.get('/atlantis')).statusCode, 404);
  const old = await client(app).get('/parks/abercrombie-park?x=1');
  assert.equal(old.statusCode, 301);
  assert.equal(old.headers.location, '/st-pete/parks/abercrombie-park?x=1');
  assert.equal((await client(app).get('/parks/sigler-park')).headers.location, '/westminster/parks/sigler-park');
  assert.equal((await client(app).get('/parks/no-such-park')).statusCode, 404);
});

test('the city you last looked at is remembered: home, /parks and /passport follow it', async () => {
  const { app } = citiesApp();
  const c = client(app);
  assert.match((await c.get('/')).body, /Your passport to St\. Pete parks/);
  const wm = await c.get('/westminster');
  assert.match(wm.body, /Your passport to Westminster parks/);
  assert.match(wm.body, /Not affiliated with the City of Westminster/);
  assert.match(wm.body, /href="\/westminster\/parks">Parks</);
  assert.ok(wm.cookies.some((k) => k.name === 'pp_city' && k.value === 'westminster' && k.httpOnly));
  assert.match((await c.get('/')).body, /Your passport to Westminster parks/);
  assert.equal((await c.get('/parks?q=sig')).headers.location, '/westminster/parks?q=sig');
  // A slug that exists in both cities: the old URL goes to the remembered city's park.
  importParksCsv(app.db, [PARK_CSV_COLUMNS.join(','), 'liberty-park,Liberty Park,,,27.79,-82.66,,,,0'].join('\n'));
  assert.equal((await c.get('/parks/liberty-park')).headers.location, '/westminster/parks/liberty-park');
  assert.equal((await client(app).get('/parks/liberty-park')).headers.location, '/st-pete/parks/liberty-park');
  const sam = await member(app);
  assert.equal((await sam.get('/passport')).headers.location, '/st-pete/passport');
  await sam.get('/westminster/parks');
  assert.equal((await sam.get('/passport')).headers.location, '/westminster/passport');
});

test('"today" for a stamp is today where the park is; Early Bird reads the park\'s local clock', async () => {
  // 2026-06-02 05:30 UTC is 10:30 pm on June 1 in Westminster and 1:30 am on June 2 in St. Pete.
  const { app, db } = citiesApp({ now: testClock('2026-06-02T05:30:00Z') });
  const sam = await member(app);
  await sam.post('/westminster/parks/sigler-park/checkin', { lat: SIGLER.lat, lng: SIGLER.lng, accuracy: '10' });
  await sam.post('/st-pete/parks/abercrombie-park/checkin', { lat: ABERCROMBIE.lat, lng: ABERCROMBIE.lng, accuracy: '10' });
  assert.deepEqual(db.prepare('SELECT p.slug, v.visited_on FROM visits v JOIN parks p ON p.id = v.park_id ORDER BY v.id').raw().all(),
    [['sigler-park', '2026-06-01'], ['abercrombie-park', '2026-06-02']]);

  // 13:00 UTC is 6 am in Westminster (Early Bird) but 9 am in St. Pete (not).
  const early = citiesApp({ now: testClock('2026-06-03T13:00:00Z') });
  const pat = await member(early.app, 'pat@example.com');
  await pat.post('/st-pete/parks/abercrombie-park/checkin', { lat: ABERCROMBIE.lat, lng: ABERCROMBIE.lng, accuracy: '10' });
  const has = (slug) => Boolean(early.db.prepare('SELECT 1 FROM user_badges ub JOIN badges b ON b.id = ub.badge_id WHERE b.slug = ?').get(slug));
  assert.ok(!has('early-bird'));
  await pat.post('/westminster/parks/sigler-park/checkin', { lat: SIGLER.lat, lng: SIGLER.lng, accuracy: '10' });
  assert.ok(has('early-bird'));
});

test('city badges count only their city; Two-City Explorer needs stamps in two cities; boards show the city\'s badges', async () => {
  const { app, db } = citiesApp();
  const wm = cityByKey(db, 'westminster');
  // Leave Westminster with two active parks so "every park" is in reach.
  db.prepare("UPDATE parks SET active = 0 WHERE city_id = ? AND slug NOT IN ('sigler-park', 'liberty-park')").run(wm.id);
  const sam = await member(app);
  const earned = () => db.prepare(`SELECT b.slug FROM user_badges ub JOIN badges b ON b.id = ub.badge_id ORDER BY b.slug`).pluck().all();
  await sam.post('/westminster/parks/sigler-park/stamp', {});
  await sam.post('/westminster/parks/liberty-park/stamp', {});
  assert.ok(earned().includes('every-westminster-park'));
  assert.ok(!earned().includes('every-park') && !earned().includes('two-cities'));
  const board = (await sam.get('/westminster/passport')).body;
  assert.match(board, /Half of Westminster/);
  assert.doesNotMatch(board, /Half the City/); // St. Pete's, not earned
  assert.match(board, /Two-City Explorer/);
  await sam.post('/st-pete/parks/abercrombie-park/stamp', {});
  assert.ok(earned().includes('two-cities'));
  const sp = (await sam.get('/st-pete/passport')).body;
  assert.match(sp, /Half the City/);
  assert.match(sp, /Every Westminster Park/); // earned badges show everywhere
  assert.match(sp, /1 of 111 parks stamped/);
  assert.match(sp, /class="city-tabs"/);
  assert.match(sp, /href="\/westminster\/passport"/);
  // Tabs only for cities with stamps (plus the one being viewed): not Asheville, Bend, ...
  const tabs = sp.match(/<nav class="city-tabs"[\s\S]*?<\/nav>/)[0];
  assert.deepEqual([...tabs.matchAll(/class="city-tab-name">([^<]+)</g)].map((m) => m[1]), ['St. Pete', 'Westminster']);
  const bend = (await sam.get('/bend/passport')).body.match(/<nav class="city-tabs"[\s\S]*?<\/nav>/)[0];
  assert.deepEqual([...bend.matchAll(/class="city-tab-name">([^<]+)</g)].map((m) => m[1]), ['St. Pete', 'Westminster', 'Bend']);
  assert.match(sp, /Westminster · /); // history says which city once there are two
});

test('nearest-city suggestion: from the IP (looked up locally), only on "/" and only before a city is chosen', async () => {
  assert.ok(isPublicIp('8.8.8.8') && !isPublicIp('127.0.0.1') && !isPublicIp('10.1.2.3') && !isPublicIp('192.168.0.9') && !isPublicIp('nope'));
  assert.equal(await createGeoIp({ file: '' }), null);
  assert.equal(await createGeoIp({ file: '/no/such/file.mmdb' }), null);
  const fake = await createGeoIp({ file: import.meta.filename, open: async () => ({ get: (ip) => ({
    '203.0.113.7': { location: { latitude: 33.75, longitude: -117.99 } }, // near Westminster
    '203.0.113.8': { location: { latitude: 51.5, longitude: -0.12 } }, // London
  })[ip] }) });
  assert.deepEqual(fake.lookup('203.0.113.7'), { lat: 33.75, lng: -117.99 });
  assert.equal(fake.lookup('127.0.0.1'), null);

  const { app, db } = citiesApp({ geoip: fake });
  assert.equal(nearestCity(db, { lat: 33.75, lng: -117.99 }).city.key, 'westminster');
  const from = (ip, c = client(app)) => app.inject({ method: 'GET', url: '/', headers: { 'x-forwarded-for': ip, cookie: [...c.jar].map(([k, v]) => `${k}=${v}`).join('; ') } });
  const near = await from('203.0.113.7');
  assert.match(near.body, /Looks like you're near Westminster\./);
  assert.match(near.body, /<a href="\/westminster">See Westminster parks<\/a>/);
  assert.match(near.body, /Your passport to St\. Pete parks/); // a suggestion, not a switch
  assert.doesNotMatch((await from('203.0.113.8')).body, /Looks like you're near/); // too far from every city
  const chose = client(app);
  await chose.get('/st-pete');
  assert.doesNotMatch((await from('203.0.113.7', chose)).body, /Looks like you're near/);
});

test('a city link opened near another city offers that city on every page; "Not now" hides it for the day', async () => {
  const fake = await createGeoIp({ file: import.meta.filename, open: async () => ({ get: (ip) => ({
    '203.0.113.7': { location: { latitude: 33.75, longitude: -117.99 } }, // near Westminster
  })[ip] }) });
  const { app } = citiesApp({ geoip: fake });
  const get = (url, ip, cookie = '') => app.inject({ method: 'GET', url, headers: { 'x-forwarded-for': ip, cookie } });
  // A friend near Westminster opens a shared St. Pete link: the St. Pete page, plus the offer.
  for (const url of ['/st-pete', '/st-pete/parks']) {
    const page = await get(url, '203.0.113.7');
    assert.equal(page.statusCode, 200);
    assert.match(page.body, /Looks like you're near Westminster./);
    assert.match(page.body, /<a href="\/westminster">See Westminster parks<\/a>/);
    assert.match(page.body, new RegExp(`name="back" value="${url.replace(/\//g, '\\/')}"`));
  }
  assert.doesNotMatch((await get('/st-pete/parks', '127.0.0.1')).body, /Looks like you're near/); // location unknown
  assert.doesNotMatch((await get('/westminster/parks', '203.0.113.7')).body, /Looks like you're near/); // already there
  assert.doesNotMatch((await get('/st-pete/parks', '203.0.113.7', 'pp_away=westminster')).body, /Looks like you're near/); // "Not now"
  // "Not now" works signed out and goes back to the page; only local paths.
  const c = client(app);
  const notNow = await c.post('/city/away/dismiss', { city: 'westminster', back: '/st-pete/parks' });
  assert.equal(notNow.headers.location, '/st-pete/parks');
  assert.match(String(notNow.headers['set-cookie']), /pp_away=westminster/);
  assert.equal((await c.post('/city/away/dismiss', { city: 'westminster', back: '//evil.example' })).headers.location, '/');
});

test('a pal invite with ?city= opens near the invitee instead, when their IP clearly says so; signing up makes it home', async () => {
  const fake = await createGeoIp({ file: import.meta.filename, open: async () => ({ get: (ip) => ({
    '203.0.113.7': { location: { latitude: 33.75, longitude: -117.99 } }, // near Westminster
  })[ip] }) });
  const { app, db } = citiesApp({ geoip: fake });
  await member(app, 'ana@example.com');
  const ana = db.prepare("SELECT id FROM users WHERE email = 'ana@example.com'").pluck().get();
  const token = inviteTokenFor(db, ana);
  const url = `/pals/invite/${token}?city=st-pete`;
  const open = (ip) => app.inject({ method: 'GET', url, headers: { 'x-forwarded-for': ip } });
  // Near Westminster: Westminster's invite page, remembered, with a line about the inviter's city.
  const near = await open('203.0.113.7');
  assert.equal(near.statusCode, 200);
  assert.match(near.body, /Sam explores St\. Pete\. You(?:'|&#39;)re near Westminster, so your passport starts there\./);
  assert.match(String(near.headers['set-cookie']), /pp_city=westminster/);
  // Location unknown (or a preview fetcher far from every city): the link's city, as before.
  const far = await open('127.0.0.1');
  assert.doesNotMatch(far.body, /so your passport starts there/);
  assert.match(String(far.headers['set-cookie']), /pp_city=st-pete/);
  // Signing up after the near visit makes Westminster home.
  const friend = client(app);
  friend.jar.set('pp_city', 'westminster');
  await friend.post('/signup', { display_name: 'Wes', email: 'wes2@example.com', password: PW });
  assert.equal(db.prepare("SELECT c.key FROM users u JOIN city_themes c ON c.id = u.home_city_id WHERE u.email = 'wes2@example.com'").pluck().get(), 'westminster');
});

test('a pal invite link carries the inviter\'s home city, not the city they\'re browsing; members keep their own city', async () => {
  const { app } = citiesApp();
  const dzuy = await member(app, 'dzuy@example.com'); // home St. Pete
  await dzuy.get('/lakeland/parks'); // on a trip
  const link = (await dzuy.get('/pals')).body.match(/\/pals\/invite\/[A-Za-z0-9_-]+\?city=([a-z-]+)/);
  assert.equal(link[1], 'st-pete');
  // A St. Pete member opening a Lakeland invite link stays in St. Pete.
  const her = await member(app, 'her@example.com');
  await her.get('/st-pete/parks');
  const page = await her.get(link[0].replace('city=st-pete', 'city=lakeland'));
  assert.equal(page.statusCode, 200);
  assert.match(String(page.headers['set-cookie']), /pp_city=st-pete/);
  assert.equal((await her.get('/parks')).headers.location, '/st-pete/parks');
  // A newcomer still gets the link's city.
  assert.match(String((await client(app).get(link[0].replace('city=st-pete', 'city=lakeland'))).headers['set-cookie']), /pp_city=lakeland/);
});

test('admin: the city bar switches parks, import and theme to a city; new parks go in it and must be inside it', async () => {
  const { app, db } = citiesApp();
  const admin = await member(app, 'admin@example.com');
  db.prepare("UPDATE users SET is_admin = 1 WHERE email = 'admin@example.com'").run();
  assert.match((await admin.get('/admin/parks')).body, /<h1>St\. Pete parks<\/h1>/);
  const sw = await admin.post('/admin/city/use', { city: 'westminster', back: '/admin/parks' });
  assert.equal(sw.headers.location, '/admin/parks');
  const list = (await admin.get('/admin/parks')).body;
  assert.match(list, /<h1>Westminster parks<\/h1>/);
  assert.match(list, /Sigler Park/);
  assert.doesNotMatch(list, /Abercrombie/);
  assert.match((await admin.get('/admin/city')).body, /Westminster's landmark icons/);
  assert.match((await admin.get('/admin/parks/new')).body, /data-center="33\.755,-117\.985"/);
  const form = { name: 'New Park', slug: 'new-park', lat: '27.8', lng: '-82.7', checkin_radius_m: '150', active: '1' };
  assert.match((await admin.post('/admin/parks/new', form)).body, /Lat\/lng is outside Westminster/);
  const ok = await admin.post('/admin/parks/new', { ...form, lat: '33.75', lng: '-118.0' });
  assert.equal(ok.statusCode, 303);
  assert.equal(db.prepare("SELECT c.key FROM parks p JOIN city_themes c ON c.id = p.city_id WHERE p.slug = 'new-park'").pluck().get(), 'westminster');
  assert.equal((await admin.post('/admin/city/use', { city: 'atlantis', back: '/admin' })).statusCode, 404);
});

test('QA: admin forms keep the city they showed; next park and the week stay in the viewed city', async () => {
  const { app, db } = citiesApp({ now: testClock('2026-06-03T16:00:00Z') });
  const admin = await member(app, 'admin@example.com');
  db.prepare("UPDATE users SET is_admin = 1 WHERE email = 'admin@example.com'").run();
  const page = (await admin.get('/admin/city')).body; // shown for St. Pete
  assert.match(page, /action="\/admin\/city\/settings\?city=st-pete"/);
  await admin.get('/westminster'); // another tab switches the current city
  const save = await admin.post('/admin/city/settings?city=st-pete', { city_name: 'St. Petersburg', tagline: 'Sunshine City', accent: '#FF7A59', accent_2: '#7C6CF2' });
  assert.equal(save.headers.location, '/admin/city?done=saved&city=st-pete');
  assert.equal(cityByKey(db, 'westminster').tagline, 'Little Saigon'); // untouched
  assert.match((await admin.get('/admin/parks/new')).body, /action="\/admin\/parks\/new\?city=westminster"/);
  const sigler = db.prepare("SELECT id FROM parks WHERE slug = 'sigler-park'").pluck().get();
  db.prepare('UPDATE parks SET lat = NULL, lng = NULL WHERE id = ?').run(sigler);
  assert.match((await admin.get(`/admin/parks/${sigler}`)).body, /data-center="33\.755,-117\.985"/);

  // Next park: from the last stamp in the city being viewed, not a stamp in another city.
  await admin.post('/st-pete/parks/abercrombie-park/stamp', {});
  await admin.post('/westminster/parks/liberty-park/stamp', {});
  await admin.post('/st-pete/parks/crescent-lake-park/stamp', {});
  const wm = (await admin.get('/westminster/passport')).body;
  const next = wm.match(/Closest new park<\/span><strong>([^<]+)</)[1];
  assert.ok(db.prepare("SELECT 1 FROM parks p JOIN city_themes c ON c.id = p.city_id WHERE c.key = 'westminster' AND p.name = ?").get(next), next);
});

test('QA: a migration that drops a table must say so and runs with foreign keys off', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-mig-'));
  try {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    fs.writeFileSync(path.join(dir, '001_a.sql'), 'CREATE TABLE a (id INTEGER PRIMARY KEY); CREATE TABLE b (a_id INTEGER REFERENCES a(id) ON DELETE CASCADE); INSERT INTO a VALUES (1); INSERT INTO b VALUES (1);');
    fs.writeFileSync(path.join(dir, '002_rebuild.sql'), 'CREATE TABLE a2 (id INTEGER PRIMARY KEY); INSERT INTO a2 SELECT id FROM a; DROP TABLE a; ALTER TABLE a2 RENAME TO a;');
    assert.throws(() => migrate(db, dir), /drops a table/);
    assert.equal(db.prepare('SELECT COUNT(*) FROM b').pluck().get(), 1);
    // With the marker (even behind a BOM) it runs with foreign keys off: the rows that point at a stay.
    fs.writeFileSync(path.join(dir, '002_rebuild.sql'), '\uFEFF-- migrate:foreign-keys-off\n' + fs.readFileSync(path.join(dir, '002_rebuild.sql'), 'utf8'));
    migrate(db, dir);
    assert.equal(db.prepare('SELECT COUNT(*) FROM b').pluck().get(), 1);
    assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('share previews and invites are city-specific: image, alt text and title; ?city= links; {city} in the invitation', async () => {
  const { app, db, mailer } = citiesApp();
  const meta = (body, prop) => (body.match(new RegExp(`<meta (?:property|name)="${prop}" content="([^"]*)"`)) || [])[1];
  const wm = (await client(app).get('/westminster/parks')).body;
  assert.equal(meta(wm, 'og:image'), 'http://test.local/og/westminster.jpg');
  assert.match(meta(wm, 'og:image:alt'), /stamp every Westminster park/);
  assert.equal(meta(wm, 'og:title'), 'Westminster parks · Parks Passport');
  assert.match(meta(wm, 'description'), /Westminster, California/);
  const sp = (await client(app).get('/st-pete')).body;
  assert.equal(meta(sp, 'og:image'), 'http://test.local/og/parks-passport.jpg');
  assert.match(meta(sp, 'og:image:alt'), /St\. Pete Pier/);

  // A link with ?city= opens (and remembers) that city.
  const friend = client(app);
  assert.match((await friend.get('/?city=westminster')).body, /Your passport to Westminster parks/);
  assert.match((await friend.get('/')).body, /Your passport to Westminster parks/);

  // The Park Pals invite link carries the inviter's home city; the admin's email invitation, the
  // city the admin is working in.
  const sam = await member(app);
  await sam.get('/asheville');
  assert.match((await sam.get('/pals')).body, /\/pals\/invite\/[\w-]+\?city=st-pete"/);
  db.prepare("UPDATE users SET is_admin = 1 WHERE email = 'sam@example.com'").run();
  await sam.post('/admin/invites', { invite_email: 'new@example.com', invite_name: 'Nia' });
  const mail = mailer.sent.at(-1);
  assert.match(mail.text, /a free passport for Asheville parks/);
  assert.match(mail.text, /\/join\/[\w-]+\?city=asheville/);
});

test('home city: set where you join, opening the site goes there, changeable in Account; away nudge', async () => {
  const fake = await createGeoIp({ file: import.meta.filename, open: async () => ({ get: (ip) => ({
    '203.0.113.7': { location: { latitude: 33.75, longitude: -117.99 } }, // near Westminster
  })[ip] }) });
  const { app, db } = citiesApp({ geoip: fake });
  const cookie = (c) => [...c.jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const open = (c, ip = '127.0.0.1', url = '/') => app.inject({ method: 'GET', url, headers: { 'x-forwarded-for': ip, cookie: cookie(c) } });
  const homeOf = (email) => db.prepare('SELECT c.key FROM users u JOIN city_themes c ON c.id = u.home_city_id WHERE u.email = ?').pluck().get(email);

  // Signed up from Westminster: Westminster is home.
  const wes = client(app);
  await wes.get('/westminster');
  await wes.post('/signup', { display_name: 'Wes', email: 'wes@example.com', password: PW });
  assert.equal(homeOf('wes@example.com'), 'westminster');
  // Browsing St. Pete, then opening the site again: home.
  await wes.get('/st-pete/parks');
  assert.equal((await wes.get('/passport')).headers.location, '/st-pete/passport'); // stays where you browse
  assert.match((await wes.get('/')).body, /href="\/westminster\/parks"/);
  assert.equal((await wes.get('/passport')).headers.location, '/westminster/passport');
  // Members don't get the footer city list; visitors do.
  assert.doesNotMatch((await open(wes)).body, /class="footer-cities"/);
  assert.match((await client(app).get('/')).body, /class="footer-cities"/);

  // Account: change home city.
  const acct = (await wes.get('/account')).body;
  assert.match(acct, /<option value="westminster" selected>/);
  assert.equal((await wes.post('/account/home-city', { city: 'nowhere' })).statusCode, 422);
  assert.equal((await wes.post('/account/home-city', { city: 'st-pete' })).headers.location, '/account?done=home');
  assert.equal(homeOf('wes@example.com'), 'st-pete');
  assert.match((await wes.get('/account?done=home')).body, /Parks Passport now opens in St\. Pete\./);
  assert.equal((await wes.post('/account/home-city', { city: 'westminster' }, { csrf: false })).statusCode, 403);

  // Opening the site near Westminster (home St. Pete): a nudge, not a switch; "Not now" hides it for the day.
  const nudged = await open(wes, '203.0.113.7');
  assert.match(nudged.body, /You're near Westminster\. Explore its parks while you're here\?|You&#39;re near Westminster\. Explore its parks while you&#39;re here\?/);
  assert.match(nudged.body, /<a href="\/westminster">See Westminster parks<\/a>/);
  assert.match(nudged.body, /href="\/st-pete\/parks"/);
  await wes.post('/city/away/dismiss', { city: 'westminster' });
  assert.doesNotMatch((await open(wes, '203.0.113.7')).body, /near Westminster/);
  // The device's location near Westminster opens Westminster (home St. Pete): where you are wins.
  const sam = await member(app, 'sam2@example.com');
  const there = await open(sam, '127.0.0.1', '/?lat=33.75&lng=-117.99');
  assert.match(there.body, /href="\/westminster\/parks"/);
  assert.doesNotMatch(there.body, /near Westminster/);
  assert.doesNotMatch((await open(sam)).body, /near Westminster/);
});

test('where you are wins on "/": a St. Pete member in Lakeland opens Lakeland; city pages never move', async () => {
  const { app, db } = citiesApp();
  const sam = await member(app, 'lake@example.com');
  const home = () => db.prepare("SELECT c.key FROM users u JOIN city_themes c ON c.id = u.home_city_id WHERE u.email = 'lake@example.com'").pluck().get();
  assert.equal(home(), 'st-pete');
  // In Lakeland: Lakeland opens, with its nearest parks first, and is remembered for /parks.
  const lakeland = await sam.get('/?lat=28.04200&lng=-81.95500');
  assert.equal(lakeland.statusCode, 200);
  assert.match(lakeland.body, /href="\/lakeland\/parks"/);
  assert.equal((await sam.get('/parks')).headers.location, '/lakeland/parks');
  assert.equal(home(), 'st-pete'); // the home city doesn't change
  // Far from every city (the middle of the Atlantic): home, as before.
  assert.match((await sam.get('/?lat=30&lng=-50')).body, /href="\/st-pete\/parks"/);
  // Indian Rocks Beach: the Gulf Beaches (the city of the nearest park), signed out too.
  assert.match((await client(app).get('/?lat=27.895&lng=-82.849')).body, /href="\/gulf-beaches\/parks"/);
  // A city's own page with a position: the offer, never a move.
  const list = await sam.get('/st-pete/parks?lat=28.042&lng=-81.955');
  assert.equal(list.statusCode, 200);
  assert.match(list.body, /Looks like you're near Lakeland\./);
  assert.match((await sam.get('/st-pete/parks?lat=27.771&lng=-82.638')).body, /^(?![\s\S]*Looks like you're near)/);
  // Bad coordinates are ignored.
  assert.match((await sam.get('/?lat=abc&lng=-81.9')).body, /href="\/st-pete\/parks"/);
  // St. Pete's list sorting itself in Lakeland (near=auto) becomes Lakeland's; "Sort by nearest" doesn't move.
  const auto = await sam.get('/st-pete/parks?lat=28.042&lng=-81.955&near=auto');
  assert.equal(auto.statusCode, 302);
  assert.equal(auto.headers.location, '/lakeland/parks?lat=28.042&lng=-81.955');
  assert.equal((await sam.get('/st-pete/parks?lat=28.042&lng=-81.955&near=auto&q=x')).statusCode, 302); // the client only sends it on the plain list
  assert.equal((await sam.get('/st-pete/parks?lat=27.771&lng=-82.638&near=auto')).statusCode, 200); // already here
  assert.equal((await sam.get('/st-pete/parks?lat=30&lng=-50&near=auto')).statusCode, 200); // far from every city
  await sam.post('/city/away/dismiss', { city: 'lakeland', back: '/st-pete/parks' }); // "Not now"
  assert.equal((await sam.get('/st-pete/parks?lat=28.042&lng=-81.955&near=auto')).statusCode, 200);
});

test('Largo, Pinellas Park, Seminole and Safety Harbor: each City\'s own parks, run by that City; county parks stay put', async () => {
  const { app, db } = citiesApp();
  const manager = async (url) => (await app.inject({ url })).body.match(/<p class="park-manager">Managed by ([^<]+)<\/p>/)?.[1];
  assert.equal(await manager('/largo/parks/largo-central-park'), 'the City of Largo');
  assert.equal(await manager('/pinellas-park/parks/sparkle-lake-park'), 'the City of Pinellas Park');
  assert.equal(await manager('/seminole/parks/blossom-lake-park'), 'the City of Seminole');
  assert.equal(await manager('/safety-harbor/parks/veterans-memorial-park-and-marina'), 'the City of Safety Harbor');
  const cityOf = (slug) => db.prepare('SELECT c.key FROM parks p JOIN city_themes c ON c.id = p.city_id WHERE p.slug = ?').pluck().all(slug);
  assert.deepEqual(cityOf('philippe-park'), ['clearwater']); // already stamped there
  assert.deepEqual(cityOf('lake-seminole-park'), ['st-pete']);
  assert.deepEqual(cityOf('eagle-lake-park'), ['clearwater']);
  const { rowsFrom } = await import('../../scripts/seed-pinellas-cities.js');
  const feature = (MUNICIPALTY, DESIGNATION, NAME, y, x) => ({ attributes: { MUNICIPALTY, DESIGNATION, NAME, FULLADDR: '1 Main St', PARKURL: 'http://cms7.revize.com/revize/largoflorida/facility_detail_T64_R49.php' }, geometry: { x, y } });
  const out = rowsFrom([feature('Largo', 'City', 'Largo Central Park', 27.915, -82.7856), feature('Largo', 'County', 'Eagle Lake Park', 27.93, -82.76),
    feature('Seminole', 'City', 'Seminole Water Front Park', 27.838, -82.782), feature('Clearwater', 'City', 'Elsewhere', 27.97, -82.8)]);
  assert.deepEqual(out.largo.map((r) => [r.name, r.city_url]), [['Largo Central Park', 'https://www.largo.com/facility_detail_T64_R49.php']]);
  assert.deepEqual(out.seminole.map((r) => r.name), ['Waterfront Park']);
});

test('migration 028 backfills home city from where members stamped most', () => {
  const db = new Database(':memory:');
  const dir = path.join(path.dirname(import.meta.filename), '../../src/db/migrations');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-mig-'));
  for (const f of fs.readdirSync(dir).filter((f) => f < '028')) fs.copyFileSync(path.join(dir, f), path.join(tmp, f));
  migrate(db, tmp);
  for (const key of ['st-pete', 'westminster', 'asheville']) seedCityPack(db, JSON.parse(fs.readFileSync(path.join(CITIES_DIR, key, 'city.json'), 'utf8')));
  const city = (k) => cityByKey(db, k).id;
  const park = (cityKey, slug) => db.prepare("INSERT INTO parks (slug, name, city_id, active, created_at, updated_at) VALUES (?, ?, ?, 1, 'x', 'x')").run(slug, slug, city(cityKey)).lastInsertRowid;
  const u = db.prepare("INSERT INTO users (email, password_hash, display_name, handle, created_at) VALUES ('a@x.com', 'h', 'A', 'a', 'x')").run().lastInsertRowid;
  const v = db.prepare("INSERT INTO visits (user_id, park_id, visited_on, visited_at, method, created_at) VALUES (?, ?, ?, ?, 'honor', 'x')");
  const [p1, p2, p3] = [park('westminster', 'w1'), park('westminster', 'w2'), park('asheville', 'a1')];
  v.run(u, p1, '2026-01-01', '2026-01-01T12:00:00Z');
  v.run(u, p2, '2026-01-02', '2026-01-02T12:00:00Z');
  v.run(u, p3, '2026-01-03', '2026-01-03T12:00:00Z');
  db.prepare("INSERT INTO users (email, password_hash, display_name, handle, created_at) VALUES ('b@x.com', 'h', 'B', 'b', 'x')").run();
  migrate(db, dir);
  assert.equal(db.prepare("SELECT home_city_id FROM users WHERE email = 'a@x.com'").pluck().get(), city('westminster'));
  assert.equal(db.prepare("SELECT home_city_id FROM users WHERE email = 'b@x.com'").pluck().get(), null);
});

test('M34 QA: signing in opens the home city; the logo keeps you in the city you browse; bogus ?city= still goes home', async () => {
  const { app, db } = citiesApp();
  const wes = client(app);
  await wes.get('/westminster');
  await wes.post('/signup', { display_name: 'Wes', email: 'wes@example.com', password: PW });
  // A fresh device: log in, and the passport opens in Westminster.
  const phone = client(app);
  await phone.post('/login', { email: 'wes@example.com', password: PW });
  assert.equal((await phone.get('/passport')).headers.location, '/westminster/passport');
  // Browsing St. Pete, the logo points at St. Pete, not "/".
  assert.match((await phone.get('/st-pete/parks')).body, /<a class="brand" href="\/st-pete">/);
  assert.match((await client(app).get('/st-pete/parks')).body, /<a class="brand" href="\/">/); // visitors: "/"
  // A made-up ?city= doesn't skip the home city.
  assert.match((await phone.get('/?city=bogus')).body, /href="\/westminster\/parks"/);
  // An unlisted city never becomes a home city.
  db.prepare("UPDATE city_themes SET listed = 0 WHERE key = 'asheville'").run();
  clearThemeCache(db);
  const ash = client(app);
  await ash.get('/asheville');
  await ash.post('/signup', { display_name: 'Ash', email: 'ash@example.com', password: PW });
  assert.equal(db.prepare("SELECT home_city_id FROM users WHERE email = 'ash@example.com'").pluck().get(), null);
});

test('a pack\'s extra park files (county parks inside a city) are imported once, even into a city with parks, never changing a park', () => {
  const { db } = citiesApp();
  const count = (key) => db.prepare('SELECT COUNT(*) FROM parks p JOIN city_themes c ON c.id = p.city_id WHERE c.key = ?').pluck().get(key);
  assert.equal(count('st-pete'), 111);
  assert.ok(db.prepare("SELECT 1 FROM parks p JOIN city_themes c ON c.id = p.city_id WHERE c.key = 'st-pete' AND p.slug = 'fort-de-soto-park'").get());
  // An admin edits one county park and removes another; a restart changes neither.
  db.prepare("UPDATE parks SET name = 'Fort De Soto (edited)' WHERE slug = 'fort-de-soto-park'").run();
  db.prepare("DELETE FROM parks WHERE slug = 'shell-key-preserve'").run();
  seedCities(db);
  assert.equal(db.prepare("SELECT name FROM parks WHERE slug = 'fort-de-soto-park'").pluck().get(), 'Fort De Soto (edited)');
  assert.equal(db.prepare("SELECT COUNT(*) FROM parks WHERE slug = 'shell-key-preserve'").pluck().get(), 0);
  // A live city that already had parks before the file shipped still gets it, once.
  db.prepare("DELETE FROM settings WHERE key = 'pack_parks:clearwater/pinellas-county-parks.csv'").run();
  db.prepare("DELETE FROM parks WHERE slug IN ('philippe-park', 'eagle-lake-park')").run();
  const [cw] = seedCities(db).filter((c) => c.key === 'clearwater');
  assert.equal(cw.extraParks, 2);
  assert.equal(count('clearwater'), 88);
});

test('every park in every pack (and its extra park files) imports: no rejected rows', () => {
  const { db } = makeApp();
  seedBadges(db);
  const seeded = seedCities(db);
  for (const c of seeded) {
    assert.deepEqual(c.parks?.invalid || [], [], `${c.key}/parks.csv`);
    assert.deepEqual(c.invalidExtraParks, [], `${c.key} extra park files`);
  }
  // Florida's state parks: the statewide pack, plus the few inside a city or county pack.
  const inPack = (key) => db.prepare("SELECT p.slug FROM parks p JOIN city_themes c ON c.id = p.city_id WHERE c.key = ? AND p.slug LIKE '%state-park%'").pluck().all(key);
  assert.deepEqual(inPack('clearwater').sort(), ['caladesi-island-state-park', 'honeymoon-island-state-park']);
  assert.deepEqual(inPack('st-pete').sort(), ['egmont-key-state-park', 'skyway-fishing-pier-state-park']);
  assert.ok(inPack('florida-state-parks').includes('ichetucknee-springs-state-park'));
});

test('a park page says who runs the park: the city, the county or the state', async () => {
  const { app, db } = citiesApp();
  const c = client(app);
  const manager = async (url) => ((await c.get(url)).body.match(/<p class="park-manager">Managed by ([^<]+)<\/p>/) || [])[1];
  assert.equal(await manager('/st-pete/parks/abercrombie-park'), 'the City of St. Petersburg');
  assert.equal(await manager('/st-pete/parks/fort-de-soto-park'), 'Pinellas County');
  assert.equal(await manager('/clearwater/parks/honeymoon-island-state-park'), 'Florida State Parks');
  assert.equal(await manager('/pinellas/parks/fred-howard-park'), 'Pinellas County');
  assert.equal(await manager('/florida-state-parks/parks/ichetucknee-springs-state-park'), 'Florida State Parks');

  // Production imported the county and state parks before the column existed: the migration fills it in.
  db.prepare('UPDATE parks SET managed_by = NULL').run();
  const sql = fs.readFileSync(path.join(import.meta.dirname, '../../src/db/migrations/035_park_managed_by.sql'), 'utf8');
  db.exec(sql.split('\n').filter((l) => !/^ALTER TABLE/.test(l)).join('\n'));
  const by = (slug) => db.prepare('SELECT managed_by FROM parks WHERE slug = ?').pluck().get(slug);
  assert.equal(by('fort-de-soto-park'), 'Pinellas County');
  assert.equal(by('honeymoon-island-state-park'), 'Florida State Parks');
  assert.equal(by('anclote-key-preserve-state-park'), 'Florida State Parks');
  assert.equal(by('fred-howard-park'), null); // the county pack's own parks: its manager
  assert.equal(by('abercrombie-park'), null);
});

test('closed and partly closed parks are tagged on their cards and explained on their pages (Asheville after Helene)', async () => {
  const { app, db } = citiesApp();
  const c = client(app);
  const list = (await c.get('/asheville/parks')).body;
  const card = (slug) => (list.match(new RegExp(`<li class="park-card[^"]*" data-slug="${slug}"[\\s\\S]*?</li>`)) || [''])[0];
  assert.match(card('french-broad-river-park'), /<p class="closure-tag is-closed">.*Closed<\/p>/);
  assert.match(card('recreation-park'), /<p class="closure-tag is-partial">.*Partly closed<\/p>/);
  assert.doesNotMatch(card('aston-park'), /closure-tag/);
  assert.equal((list.match(/class="closure-tag/g) || []).length, 6);
  const page = (await c.get('/asheville/parks/recreation-park')).body;
  assert.match(page, /<p class="closure-note is-partial"><strong>Partly closed\.<\/strong> Since Tropical Storm Helene, the outdoor pool, playground and restrooms are closed\./);
  assert.match(page, /href="https:\/\/www\.ashevillenc\.gov\/locations\/recreation-park\/">Check the latest/);
  assert.doesNotMatch((await c.get('/asheville/parks/aston-park')).body, /closure-note/);

  // Asheville's parks were imported before the columns existed: the migration marks the same six.
  const ashClosures = () => db.prepare("SELECT slug, closure, closure_note FROM parks WHERE closure IS NOT NULL AND city_id = (SELECT id FROM city_themes WHERE key = 'asheville') ORDER BY slug").all();
  const before = ashClosures();
  assert.equal(before.length, 6);
  db.prepare('UPDATE parks SET closure = NULL, closure_note = NULL').run();
  const sql = fs.readFileSync(path.join(import.meta.dirname, '../../src/db/migrations/036_park_closure.sql'), 'utf8');
  db.exec(sql.split('\n').filter((l) => !/^ALTER TABLE/.test(l)).join('\n'));
  assert.deepEqual(ashClosures(), before);

  // A CSV with the columns sets and clears them; one without them leaves them alone.
  const ash = db.prepare("SELECT id FROM city_themes WHERE key = 'asheville'").pluck().get();
  const row = parseCsv(fs.readFileSync(path.join(CITIES_DIR, 'asheville', 'parks.csv'), 'utf8')).find((r) => r.slug === 'aston-park');
  const csv = (extra) => [[...PARK_CSV_COLUMNS, ...Object.keys(extra)].join(','),
    [...PARK_CSV_COLUMNS.map((k) => `"${row[k]}"`), ...Object.values(extra)].join(',')].join('\n');
  const aston = () => db.prepare("SELECT closure, closure_note FROM parks WHERE slug = 'aston-park' AND city_id = ?").get(ash);
  assert.equal(importParksCsv(db, csv({ closure: 'Partial', closure_note: 'Tennis  courts closed' }), { cityId: ash }).updated, 1);
  assert.deepEqual(aston(), { closure: 'partial', closure_note: 'Tennis courts closed' });
  assert.equal(importParksCsv(db, csv({}), { cityId: ash }).unchanged, 1);
  assert.deepEqual(aston(), { closure: 'partial', closure_note: 'Tennis courts closed' });
  assert.equal(importParksCsv(db, csv({ closure: '', closure_note: '' }), { cityId: ash }).updated, 1);
  assert.deepEqual(aston(), { closure: null, closure_note: null });
  assert.equal(importParksCsv(db, csv({ closure: 'gone' }), { cityId: ash }).invalid[0].reason, 'closure must be closed, partial or blank');
});

test('city pickers group cities by state, states and cities A–Z (every shipped pack has a state)', () => {
  const { db } = citiesApp();
  const cities = listCities(db);
  assert.ok(cities.every((c) => cityState(c) !== 'Other'), 'each pack\'s copy.place ends with its state');
  const groups = citiesByState(cities);
  const states = groups.map((g) => g.state);
  assert.deepEqual(states, [...states].sort((a, b) => a.localeCompare(b)));
  assert.ok(states.indexOf('California') < states.indexOf('Florida'));
  const fl = groups.find((g) => g.state === 'Florida').cities.map((c) => c.name);
  assert.deepEqual(fl, [...fl].sort((a, b) => a.localeCompare(b)));
  assert.ok(fl.includes('Florida State Parks') && fl.includes('Pinellas County'), 'counties and statewide packs sit under their state');
  assert.equal(groups.flatMap((g) => g.cities).length, cities.length);
  assert.equal(listCities(db)[0].key, 'st-pete', 'the default city is unchanged');
  // A pack with no place goes last, under "Other".
  const odd = { name: 'Nowhere', copy: { place: 'Nowhere' } };
  assert.equal(cityState(odd), 'Other');
  assert.equal(citiesByState([odd, cities[0]]).at(-1).state, 'Other');
});

test('the admin city bar and home page list cities under state headings', async () => {
  const { app, db } = citiesApp();
  const home = (await client(app).get('/')).body;
  assert.match(home, /<h3>California<\/h3>[\s\S]*<h3>Florida<\/h3>/);
  assert.match(home, /class="footer-cities"[\s\S]*footer-state">California:/);
  const admin = await member(app, 'admin@example.com');
  db.prepare("UPDATE users SET is_admin = 1 WHERE email = 'admin@example.com'").run();
  const bar = (await admin.get('/admin/city')).body;
  assert.match(bar, /<optgroup label="California"><option value="westminster">Westminster<\/option><\/optgroup>/);
  assert.match(bar, /<optgroup label="Florida"><option value="clearwater">Clearwater<\/option><option value="florida-state-parks">Florida State Parks<\/option>/);
  assert.match(bar, /<option value="st-pete" selected>St\. Petersburg<\/option>/);
});

test('Lakeland: the City\'s "Closure Updates" become closure notes; "Open" and "Contact …" leave a park open', async () => {
  const { closureFrom } = await import('../../scripts/seed-lakeland.js');
  assert.deepEqual(closureFrom('⚠️Playgrounds closed for refurbishment⚠️'), { closure: 'partial', closure_note: 'Playgrounds closed for refurbishment.' });
  assert.deepEqual(closureFrom('Park closed until further notice'), { closure: 'closed', closure_note: 'Park closed until further notice.' });
  for (const open of ['Open', 'Open Regular Schedule (closed on weekends)', 'Contact PAL for Info.', null, '']) {
    assert.deepEqual(closureFrom(open), { closure: '', closure_note: '' }, String(open));
  }
  const { db } = citiesApp();
  assert.deepEqual(db.prepare("SELECT p.closure, p.closure_note FROM parks p JOIN city_themes c ON c.id = p.city_id WHERE c.key = 'lakeland' AND p.closure IS NOT NULL").all(),
    [{ closure: 'partial', closure_note: 'Playgrounds closed for refurbishment.' }]);
});

test('Gulf Beaches: each park says which town (or the County) runs it; the pack goes by town, not St. Pete\'s map box', async () => {
  const { app, db } = citiesApp();
  const c = client(app);
  const manager = async (url) => ((await c.get(url)).body.match(/<p class="park-manager">Managed by ([^<]+)<\/p>/) || [])[1];
  assert.equal(await manager('/gulf-beaches/parks/upham-beach-park'), 'the City of St. Pete Beach');
  assert.equal(await manager('/gulf-beaches/parks/pass-a-grille-park'), 'the City of St. Pete Beach');
  assert.equal(await manager('/gulf-beaches/parks/thelma-spitzer-park'), 'the Town of Redington Shores');
  assert.equal(await manager('/gulf-beaches/parks/madeira-beach-access'), 'Pinellas County');
  const rows = parseCsv(fs.readFileSync(path.join(CITIES_DIR, 'gulf-beaches', 'parks.csv'), 'utf8'));
  assert.ok(rows.every((r) => r.managed_by), 'every park names who runs it');
  // Inside St. Pete's rough box, but not St. Petersburg: none of these went to St. Pete.
  const stPete = db.prepare("SELECT slug FROM parks p JOIN city_themes t ON t.id = p.city_id WHERE t.key = 'st-pete'").pluck().all();
  assert.ok(!stPete.some((s) => ['upham-beach-park', 'pass-a-grille-park', 'kingfish-park', 'chase-park'].includes(s)));
  const { rowsFrom } = await import('../../scripts/seed-gulf-beaches.js');
  const f = (NAME, MUNICIPALTY, DESIGNATION, extra = {}) => ({ attributes: { NAME, MUNICIPALTY, DESIGNATION, FULLADDR: '1 Gulf Blvd', PARKURL: 'http://example.org/p', ...extra }, geometry: { x: -82.8, y: 27.8 } });
  const out = rowsFrom([f('Town Park', 'Redington Beach', 'City'), f('Williams Park', 'St Petersburg', 'City', { NAME: 'Williams Park' }),
    f('Tennis Court', 'Redington Shores', 'City'), f('Madeira Beach Access', 'Madeira Beach', 'County', { PARK_TYPE: 'Beach Access Park' })]);
  assert.deepEqual(out.map((r) => [r.name, r.managed_by, r.city_url]), [
    ['Redington Beach Town Park', 'the Town of Redington Beach', 'https://example.org/p'],
    ['Madeira Beach Access', 'Pinellas County', 'https://pinellas.gov/madeira-beach-access/']]);
  assert.equal(out[1].categories, 'beach');
});

test('the park map dragged onto another city: GET /city/at names the city of the park nearest the map center', async () => {
  const { app } = citiesApp();
  const c = client(app);
  const at = async (q) => { const r = await c.get(`/city/at?${q}`); assert.equal(r.statusCode, 200); return JSON.parse(r.body).city; };
  // Crest Lake Park, Clearwater; downtown St. Pete.
  assert.deepEqual(await at('lat=27.963&lng=-82.773'), { key: 'clearwater', name: 'Clearwater', url: '/clearwater/parks' });
  assert.equal((await at('lat=27.771&lng=-82.638')).key, 'st-pete');
  // Open Gulf, far from every park; bad or missing coordinates: no city, so the list stays.
  assert.equal(await at('lat=27.7&lng=-83.3'), null);
  assert.equal(await at('lat=abc&lng=-82.7'), null);
  assert.equal(await at(''), null);
  // From St. Pete: Clearwater still; but Chase Park in Gulfport (a Gulf Beaches park inside St. Pete,
  // with St. Pete parks around it) keeps the St. Pete list, so overlapping packs don't flip.
  assert.equal((await at('lat=27.963&lng=-82.773&from=st-pete')).key, 'clearwater');
  assert.equal((await at('lat=27.743&lng=-82.706')).key, 'gulf-beaches');
  assert.equal(await at('lat=27.743&lng=-82.706&from=st-pete'), null);
  // The list it lands on (?view=) doesn't offer the city you dragged away from.
  const sam = await member(app, 'drag@example.com');
  assert.match((await sam.get('/clearwater/parks?lat=27.771&lng=-82.638')).body, /Looks like you're near St\. Pete/);
  assert.doesNotMatch((await sam.get('/clearwater/parks?lat=27.771&lng=-82.638&view=27.963,-82.773,13')).body, /Looks like you're near/);
});

test('Zillow-style pins: GET /city/parks gives every other city\'s parks in the map area, once each', async () => {
  const { app } = citiesApp();
  const get = async (q, c = client(app)) => JSON.parse((await c.get(`/city/parks?${q}`)).body).parks;
  // St. Pete's map dragged north over Clearwater: Clearwater's parks, not St. Pete's own.
  const north = await get('minLat=27.90&maxLat=28.05&minLng=-82.86&maxLng=-82.70&from=st-pete');
  assert.ok(north.some((p) => p.city === 'Clearwater' && p.name === 'Crest Lake Park' && p.url === '/clearwater/parks/crest-lake-park'));
  assert.ok(north.every((p) => !p.url.startsWith('/st-pete/')));
  assert.deepEqual(Object.keys(north[0]).sort(), ['city', 'lat', 'lng', 'name', 'url']); // public fields only, signed out
  assert.equal(new Set(north.map((p) => `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`)).size, north.length); // one pin per spot
  // Downtown St. Pete from St. Pete: no county duplicates of its own parks.
  const home = await get('minLat=27.76&maxLat=27.78&minLng=-82.65&maxLng=-82.63&from=st-pete');
  assert.ok(home.every((p) => !p.url.startsWith('/st-pete/')));
  // Zoomed out past a region, or a bad box: nothing.
  assert.deepEqual(await get('minLat=26&maxLat=29&minLng=-83&maxLng=-81&from=st-pete'), []);
  assert.deepEqual(await get('minLat=x&maxLat=28&minLng=-83&maxLng=-82'), []);
  // Signed in: whether I stamped each one.
  const sam = await member(app, 'pins@example.com');
  assert.equal(typeof (await get('minLat=27.90&maxLat=28.05&minLng=-82.86&maxLng=-82.70&from=st-pete', sam))[0].stamped, 'boolean');
});
