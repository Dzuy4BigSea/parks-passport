// Park card cover photos: your own newest photo of a park, for you only; else the newest public one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeApp, client, testClock } from './helpers.js';
import { importParksCsv, PARK_CSV_COLUMNS } from '../../src/domain/csv-import.js';
import { seedCities } from '../../src/db/seed.js';
import { parkCardExtras } from '../../src/domain/parks.js';

test('a member sees their own photo as the park cover, whatever its visibility; others see the newest public one', async () => {
  const now = testClock('2026-06-06T16:00:00Z');
  const { db, app } = makeApp({ now });
  seedCities(db);
  importParksCsv(db, [PARK_CSV_COLUMNS.join(','), 'a-park,A Park,,,27.800,-82.700,,,,0'].join('\n'));
  const ids = {};
  for (const name of ['ana', 'ben']) {
    await client(app).post('/signup', { display_name: name, email: `${name}@example.com`, password: 'correct horse battery' });
    ids[name] = db.prepare('SELECT id FROM users WHERE email = ?').pluck().get(`${name}@example.com`);
  }
  const park = db.prepare("SELECT id FROM parks WHERE slug = 'a-park'").pluck().get();
  let n = 0;
  const photo = (user, visibility, hidden = 0) => Number(db.prepare(`INSERT INTO photos (user_id, park_id, file_key, width, height, visibility, hidden, created_at)
    VALUES (?, ?, ?, 400, 400, ?, ?, ?)`).run(user, park, `k${n += 1}`, visibility, hidden, now().toISOString()).lastInsertRowid);
  const cover = (userId) => parkCardExtras(db, [park], { userId }).get(park).photoId;

  assert.equal(cover(ids.ana), null);
  const shared = photo(ids.ben, 'public');
  assert.equal(cover(null), shared); // visitors and members without a photo: the newest public one
  assert.equal(cover(ids.ana), shared);
  const mine = photo(ids.ana, 'private');
  assert.equal(cover(ids.ana), mine); // Ana's own photo, even "Only me", is her cover
  assert.equal(cover(ids.ben), shared); // and nobody else's
  assert.equal(cover(null), shared);
  photo(ids.ana, 'public', 1); // hidden by a moderator: never a cover
  assert.equal(cover(ids.ana), mine);
});
