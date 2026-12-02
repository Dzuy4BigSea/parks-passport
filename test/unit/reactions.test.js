// M41: Reactions between Park Pals (SPEC Flow 26).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeApp, client, testClock } from './helpers.js';
import { importParksCsv, PARK_CSV_COLUMNS } from '../../src/domain/csv-import.js';
import { seedCities } from '../../src/db/seed.js';
import { toggleReaction, reactionsFor } from '../../src/domain/reactions.js';
import { markAllRead } from '../../src/domain/notifications.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { migrate } from '../../src/db/index.js';

const PW = 'correct horse battery';

async function world() {
  const now = testClock('2026-06-06T16:00:00Z');
  const made = makeApp({ now });
  const { db, app } = made;
  seedCities(db);
  importParksCsv(db, [PARK_CSV_COLUMNS.join(','), 'a-park,A Park,,,27.800,-82.700,,,,0'].join('\n'));
  const people = {};
  for (const name of ['ana', 'ben', 'cat', 'dee']) {
    const c = client(app);
    await c.post('/signup', { display_name: name, email: `${name}@example.com`, password: PW });
    people[name] = { c, id: db.prepare('SELECT id FROM users WHERE email = ?').pluck().get(`${name}@example.com`) };
  }
  const link = (x, y) => { const [a, b] = x < y ? [x, y] : [y, x]; db.prepare('INSERT INTO pal_links (user_a, user_b, created_at) VALUES (?, ?, ?)').run(a, b, now().toISOString()); };
  // Ana shares with pals; Ben and Cat are her pals; Dee isn't.
  db.prepare("UPDATE users SET default_visibility = 'pals' WHERE id = ?").run(people.ana.id);
  link(people.ana.id, people.ben.id);
  link(people.ana.id, people.cat.id);
  await people.ana.c.post('/st-pete/parks/a-park/stamp', {});
  const visit = db.prepare('SELECT id FROM visits WHERE user_id = ?').pluck().get(people.ana.id);
  return { ...made, now, people, visit };
}

test('a pal reacts to a stamp in the feed and takes it back; counts and "mine" show', async () => {
  const { db, people, visit } = await world();
  const feed = (await people.ben.c.get('/pals')).body;
  assert.match(feed, new RegExp(`id="r-visit-${visit}-${people.ana.id}"`));
  assert.match(feed, /aria-label="React to ana's stamp"/);
  const react = (who, reaction) => people[who].c.post('/reactions', { type: 'visit', id: String(visit), owner: String(people.ana.id), reaction, page: '1' });
  const res = await react('ben', 'heart');
  assert.equal(res.statusCode, 303);
  assert.equal(res.headers.location, `/pals#r-visit-${visit}-${people.ana.id}`);
  await react('cat', 'heart');
  const map = reactionsFor(db, people.ben.id, [{ type: 'visit', id: visit, ownerId: people.ana.id }]);
  const mine = map.get(`visit:${visit}:${people.ana.id}`);
  assert.deepEqual(mine.counts, { heart: 2 });
  assert.deepEqual([...mine.mine], ['heart']);
  const page = (await people.ben.c.get('/pals')).body;
  assert.equal((page.match(/data-reaction=/g) || []).length, (page.match(/class="reactions"/g) || []).length, 'one heart per item');
  assert.match(page, /class="react is-on" aria-pressed="true" title="Love it" data-reaction="heart">\s*<span aria-hidden="true">❤️<\/span><span class="visually-hidden">Love it<\/span><span class="react-count">2<\/span>/);
  // Tap again: taken back.
  await react('ben', 'heart');
  assert.deepEqual(reactionsFor(db, people.ben.id, [{ type: 'visit', id: visit, ownerId: people.ana.id }]).get(`visit:${visit}:${people.ana.id}`).counts, { heart: 1 });
});

test('only pals, only what the feed shows; not your own; 404 otherwise', async () => {
  const { db, people, visit, now } = await world();
  const t = { type: 'visit', id: visit, reaction: 'heart' };
  assert.equal(toggleReaction(db, people.dee.id, t, { now: now() }), null); // not a pal
  assert.equal(toggleReaction(db, people.ana.id, t, { now: now() }), null); // her own
  assert.equal(toggleReaction(db, people.ben.id, { ...t, reaction: 'party' }, { now: now() }), null); // not the heart
  assert.equal((await people.dee.c.post('/reactions', { type: 'visit', id: String(visit), reaction: 'heart' })).statusCode, 404);
  db.prepare("UPDATE users SET default_visibility = 'private' WHERE id = ?").run(people.ana.id);
  assert.equal(toggleReaction(db, people.ben.id, t, { now: now() }), null); // she stopped sharing
});

test('one grouped notification per item, refreshed as pals react; removing a pal removes their reactions', async () => {
  const { db, people, visit } = await world();
  const react = (who, reaction) => people[who].c.post('/reactions', { type: 'visit', id: String(visit), owner: String(people.ana.id), reaction });
  await react('ben', 'heart');
  await react('cat', 'heart');
  const rows = db.prepare("SELECT * FROM notifications WHERE user_id = ? AND kind = 'reaction'").all(people.ana.id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].read_at, null);
  const list = (await people.ana.c.get('/notifications')).body;
  assert.match(list, /cat and 1 other reacted ❤️ to your stamp at A Park\./);
  assert.match(list, /href="\/st-pete\/parks\/a-park"/);
  // Taking one back doesn't notify.
  await react('cat', 'heart');
  assert.equal(db.prepare("SELECT COUNT(*) FROM notifications WHERE kind = 'reaction'").pluck().get(), 1);
  // Unlinked: Ben's reactions on Ana's things go.
  db.prepare('DELETE FROM pal_links WHERE (user_a = ? AND user_b = ?) OR (user_a = ? AND user_b = ?)').run(people.ana.id, people.ben.id, people.ben.id, people.ana.id);
  assert.equal(db.prepare('SELECT COUNT(*) FROM reactions WHERE user_id = ?').pluck().get(people.ben.id), 0);
  // Deleting the stamp removes its reactions.
  db.prepare('DELETE FROM visits WHERE id = ?').run(visit);
  assert.equal(db.prepare('SELECT COUNT(*) FROM reactions').pluck().get(), 0);
});

test('badges take reactions too (they need their owner); revoking one removes them', async () => {
  const { db, people, now } = await world();
  const badge = db.prepare('SELECT badge_id FROM user_badges WHERE user_id = ? LIMIT 1').pluck().get(people.ana.id);
  assert.ok(badge, 'the first stamp earned a badge');
  assert.equal(toggleReaction(db, people.ben.id, { type: 'badge', id: badge, reaction: 'heart' }, { now: now() }), null); // needs the owner
  assert.equal(toggleReaction(db, people.ben.id, { type: 'badge', id: badge, owner: people.ana.id, reaction: 'heart' }, { now: now() }).on, true);
  const n = db.prepare("SELECT text, link FROM notifications WHERE kind = 'reaction'").get();
  assert.match(n.text, /reacted ❤️ to your .+ badge\./);
  assert.equal(n.link, '/passport#badges');
  // Revoking the badge removes its reactions.
  db.prepare('DELETE FROM user_badges WHERE user_id = ? AND badge_id = ?').run(people.ana.id, badge);
  assert.equal(db.prepare("SELECT COUNT(*) FROM reactions WHERE target_type = 'badge'").pluck().get(), 0);
});

test('the grouped notice: back on top and unread after it was read; names whoever still reacts; gone when no one does', async () => {
  const { db, people, visit, now } = await world();
  const t = (who, reaction) => toggleReaction(db, people[who].id, { type: 'visit', id: visit, reaction }, { now: now() });
  const notice = () => db.prepare("SELECT * FROM notifications WHERE user_id = ? AND kind = 'reaction'").all(people.ana.id);
  t('ben', 'heart');
  markAllRead(db, people.ana.id, { now: now() });
  t('cat', 'heart');
  const [n] = notice();
  assert.equal(n.read_at, null);
  assert.equal(n.id, db.prepare('SELECT MAX(id) FROM notifications WHERE user_id = ?').pluck().get(people.ana.id));
  assert.match((await people.ana.c.get('/notifications')).body, /cat and 1 other reacted/);
  // Cat takes hers back: the notice now names Ben alone (not bumped).
  t('cat', 'heart');
  assert.match((await people.ana.c.get('/notifications')).body, /ben reacted ❤️ to your stamp at A Park\./);
  // Ben deletes his account: his reaction goes, and with no one left the notice goes too.
  db.prepare('DELETE FROM users WHERE id = ?').run(people.ben.id);
  assert.equal(notice().length, 0);
});

test('a reacted-to notice outlives the latest reactor\'s account while others still react', async () => {
  const { db, people, visit, now } = await world();
  toggleReaction(db, people.cat.id, { type: 'visit', id: visit, reaction: 'heart' }, { now: now() });
  now.advanceMinutes(1);
  toggleReaction(db, people.ben.id, { type: 'visit', id: visit, reaction: 'heart' }, { now: now() });
  db.prepare('DELETE FROM users WHERE id = ?').run(people.ben.id);
  assert.match((await people.ana.c.get('/notifications')).body, /cat reacted ❤️ to your stamp at A Park\./);
});

test('photos: shared ones take reactions; private or hidden ones are 404', async () => {
  const { db, people, now } = await world();
  const park = db.prepare("SELECT id FROM parks WHERE slug = 'a-park'").pluck().get();
  const photo = Number(db.prepare(`INSERT INTO photos (user_id, park_id, file_key, width, height, caption, visibility, created_at)
    VALUES (?, ?, 'x', 10, 10, '', 'pals', ?)`).run(people.ana.id, park, now().toISOString()).lastInsertRowid);
  const t = () => toggleReaction(db, people.ben.id, { type: 'photo', id: photo, reaction: 'heart' }, { now: now() });
  assert.equal(t().on, true);
  assert.match(db.prepare("SELECT link FROM notifications WHERE kind = 'reaction'").pluck().get(), /#photos$/);
  db.prepare("UPDATE photos SET visibility = 'private' WHERE id = ?").run(photo);
  assert.equal(t(), null);
  db.prepare("UPDATE photos SET visibility = 'public', hidden = 1 WHERE id = ?").run(photo);
  assert.equal(t(), null);
});

test('migration 039 turns every earlier reaction into one heart per pal per item and keeps the cleanup triggers', () => {
  const db = new Database(':memory:');
  const dir = path.join(path.dirname(import.meta.filename), '../../src/db/migrations');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-mig-'));
  for (const f of fs.readdirSync(dir).filter((f) => f < '039')) fs.copyFileSync(path.join(dir, f), path.join(tmp, f));
  migrate(db, tmp);
  const user = (h) => Number(db.prepare("INSERT INTO users (email, password_hash, display_name, handle, created_at) VALUES (?, 'h', ?, ?, 'x')").run(`${h}@x.com`, h, h).lastInsertRowid);
  const [ana, ben, cat] = [user('ana'), user('ben'), user('cat')];
  db.prepare('INSERT INTO pal_links (user_a, user_b, created_at) VALUES (?, ?, ?), (?, ?, ?)').run(ana, ben, 'x', ana, cat, 'x');
  const r = db.prepare("INSERT INTO reactions (target_type, target_id, owner_id, user_id, reaction, created_at) VALUES ('visit', 7, ?, ?, ?, ?)");
  r.run(ana, ben, 'party', '2026-01-02T00:00:00Z');
  r.run(ana, ben, 'fire', '2026-01-01T00:00:00Z');
  r.run(ana, cat, 'sun', '2026-01-03T00:00:00Z');
  migrate(db, dir);
  assert.deepEqual(db.prepare('SELECT user_id, reaction, created_at FROM reactions ORDER BY user_id').all(), [
    { user_id: ben, reaction: 'heart', created_at: '2026-01-01T00:00:00Z' },
    { user_id: cat, reaction: 'heart', created_at: '2026-01-03T00:00:00Z' },
  ]);
  assert.throws(() => r.run(ana, ben, 'party', 'x'), /CHECK/);
  // The triggers still clean up: unlinking Ben removes his heart.
  db.prepare('DELETE FROM pal_links WHERE user_a = ? AND user_b = ?').run(ana, ben);
  assert.equal(db.prepare('SELECT COUNT(*) FROM reactions').pluck().get(), 1);
});

test('the feed is grouped under one heading per day, newest first, without a date on each item', async () => {
  const { db, people, now } = await world();
  now.advanceMinutes(60 * 24 * 3);
  const park = db.prepare("SELECT id FROM parks WHERE slug = 'a-park'").pluck().get();
  db.prepare(`INSERT INTO photos (user_id, park_id, file_key, width, height, caption, visibility, created_at)
    VALUES (?, ?, 'x', 10, 10, '', 'pals', ?)`).run(people.ana.id, park, now().toISOString());
  const body = (await people.ben.c.get('/pals')).body;
  const days = [...body.matchAll(/<h3 class="feed-day">([^<]+)<\/h3>/g)].map((m) => m[1]);
  assert.deepEqual(days, ['June 9, 2026', 'June 6, 2026']);
  const june6 = body.slice(body.indexOf('June 6, 2026</h3>'));
  assert.match(june6, /ana<\/a> stamped/);
  assert.doesNotMatch(body.slice(body.indexOf('feed-h')), /<span class="muted">June/);
});
