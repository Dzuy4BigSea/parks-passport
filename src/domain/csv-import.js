import { parseCsv } from '../lib/csv.js';
import { inBounds } from './city.js';

export const PARK_CSV_COLUMNS = [
  'slug', 'name', 'address', 'phone', 'lat', 'lng', 'checkin_radius_m',
  'categories', 'city_url', 'needs_pin',
];
// Optional: who runs the park when it isn't the city's own agency ("Pinellas County"), and whether
// it's closed or partly closed (e.g. after a storm) with a short note. A file without a column leaves
// that value as it is; a blank value clears it.
export const OPTIONAL_PARK_CSV_COLUMNS = ['managed_by', 'closure', 'closure_note'];
export const CLOSURES = { closed: 'Closed', partial: 'Partly closed' };

// Rough box around the City of St. Petersburg (also in seed/cities/st-pete/city.json). Each city's
// own bounds reject coordinates outside it; the St. Pete scraper uses this copy.
export const ST_PETE_BOUNDS = { minLat: 27.60, maxLat: 27.93, minLng: -82.80, maxLng: -82.55 };

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Validates one CSV record for a city ({ name, bounds }; St. Pete when omitted). Returns { park } or { error }.
export function validateParkRow(r, city = { name: 'St. Petersburg', bounds: ST_PETE_BOUNDS }) {
  const slug = (r.slug || '').toLowerCase();
  if (!SLUG_RE.test(slug)) return { error: 'slug must be lowercase letters, digits and hyphens' };
  const name = (r.name || '').trim();
  if (!name) return { error: 'name is required' };
  if (name.length > 120) return { error: 'name is longer than 120 characters' };

  let needsPin = ['1', 'true', 'yes'].includes(String(r.needs_pin || '').toLowerCase());
  let lat = null;
  let lng = null;
  const present = (v) => v !== '' && v != null;
  if (present(r.lat) || present(r.lng)) {
    lat = Number(r.lat);
    lng = Number(r.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { error: 'lat/lng must be numbers' };
    if (!inBounds(city.bounds, lat, lng)) return { error: `lat/lng is outside ${city.name}` };
  } else {
    needsPin = true;
  }

  let radius = 150;
  if (r.checkin_radius_m) {
    radius = Number(r.checkin_radius_m);
    if (!Number.isInteger(radius) || radius < 25 || radius > 2000) {
      return { error: 'checkin_radius_m must be a whole number from 25 to 2000' };
    }
  }

  const categories = [...new Set(String(r.categories || '')
    .split('|').map((c) => c.trim().toLowerCase()).filter(Boolean))];
  if (categories.some((c) => !SLUG_RE.test(c))) return { error: 'categories must be slugs separated by |' };

  const cityUrl = (r.city_url || '').trim();
  if (cityUrl && !/^https:\/\//.test(cityUrl)) return { error: 'city_url must start with https://' };

  const managedBy = r.managed_by === undefined ? undefined : String(r.managed_by).replace(/\s+/g, ' ').trim() || null;
  if (managedBy && managedBy.length > 80) return { error: 'managed_by is longer than 80 characters' };
  const closure = r.closure === undefined ? undefined : String(r.closure).trim().toLowerCase() || null;
  if (closure && !Object.hasOwn(CLOSURES, closure)) return { error: 'closure must be closed, partial or blank' };
  const closureNote = r.closure_note === undefined ? undefined : String(r.closure_note).replace(/\s+/g, ' ').trim() || null;
  if (closureNote && closureNote.length > 200) return { error: 'closure_note is longer than 200 characters' };

  return {
    park: {
      slug, name, address: (r.address || '').trim(), phone: (r.phone || '').trim(),
      lat, lng, checkin_radius_m: radius, city_url: cityUrl, needs_pin: needsPin ? 1 : 0, categories,
      ...(managedBy === undefined ? {} : { managed_by: managedBy }),
      ...(closure === undefined ? {} : { closure }),
      ...(closureNote === undefined ? {} : { closure_note: closureNote }),
    },
  };
}

// The city a CSV goes into: the given id, else the default city (the first, St. Pete).
function importCity(db, cityId) {
  const row = cityId != null
    ? db.prepare('SELECT id, name, bounds FROM city_themes WHERE id = ?').get(cityId)
    : db.prepare('SELECT id, name, bounds FROM city_themes WHERE active = 1 ORDER BY sort, id LIMIT 1').get();
  if (!row) throw new Error('No city to import parks into');
  let bounds = null;
  try { bounds = JSON.parse(row.bounds); } catch { /* no bounds */ }
  const ok = bounds && ['minLat', 'maxLat', 'minLng', 'maxLng'].every((k) => Number.isFinite(bounds[k]));
  // A city without bounds yet (a bare St. Pete row in a new database) uses St. Pete's box.
  return { id: row.id, name: row.name, bounds: ok ? bounds : ST_PETE_BOUNDS };
}

// Upserts one city's parks from CSV text, matching on slug within that city. Re-importing the same
// file changes nothing.
export function importParksCsv(db, csvText, { now = () => new Date(), cityId = null } = {}) {
  const city = importCity(db, cityId);
  const records = parseCsv(csvText);
  const result = { added: 0, updated: 0, unchanged: 0, invalid: [] };
  const ts = now().toISOString();

  const findBySlug = db.prepare('SELECT * FROM parks WHERE city_id = ? AND slug = ?');
  const catsFor = db.prepare('SELECT category FROM park_categories WHERE park_id = ? ORDER BY category').pluck();
  const insert = db.prepare(`INSERT INTO parks
    (city_id, slug, name, address, phone, lat, lng, checkin_radius_m, city_url, needs_pin, managed_by, closure, closure_note, active, created_at, updated_at)
    VALUES (@city_id, @slug, @name, @address, @phone, @lat, @lng, @checkin_radius_m, @city_url, @needs_pin, @managed_by, @closure, @closure_note, 1, @ts, @ts)`);
  const setOptional = Object.fromEntries(OPTIONAL_PARK_CSV_COLUMNS.map((c) => [c, db.prepare(`UPDATE parks SET ${c} = ?, updated_at = ? WHERE id = ?`)]));
  const update = db.prepare(`UPDATE parks SET name=@name, address=@address, phone=@phone, lat=@lat, lng=@lng,
    checkin_radius_m=@checkin_radius_m, city_url=@city_url, needs_pin=@needs_pin, updated_at=@ts WHERE id=@id`);
  const clearCats = db.prepare('DELETE FROM park_categories WHERE park_id = ?');
  const addCat = db.prepare('INSERT INTO park_categories (park_id, category) VALUES (?, ?)');

  const fields = ['name', 'address', 'phone', 'lat', 'lng', 'checkin_radius_m', 'city_url', 'needs_pin'];
  const seen = new Set();

  db.transaction(() => {
    records.forEach((r, i) => {
      const line = i + 2; // header is line 1
      const { park, error } = validateParkRow(r, city);
      if (error) { result.invalid.push({ line, slug: r.slug || '', reason: error }); return; }
      if (seen.has(park.slug)) { result.invalid.push({ line, slug: park.slug, reason: 'duplicate slug in file' }); return; }
      seen.add(park.slug);

      const existing = findBySlug.get(city.id, park.slug);
      const cats = [...park.categories].sort();
      if (!existing) {
        const { lastInsertRowid } = insert.run({ managed_by: null, closure: null, closure_note: null, ...park, city_id: city.id, ts });
        for (const c of cats) addCat.run(lastInsertRowid, c);
        result.added++;
        return;
      }
      // The optional columns change only when the file has them.
      const changedOptional = OPTIONAL_PARK_CSV_COLUMNS.filter((c) => park[c] !== undefined && existing[c] !== park[c]);
      const same = fields.every((f) => existing[f] === park[f]) &&
        JSON.stringify(catsFor.all(existing.id)) === JSON.stringify(cats);
      if (same && !changedOptional.length) { result.unchanged++; return; }
      for (const c of changedOptional) setOptional[c].run(park[c], ts, existing.id);
      if (same) { result.updated++; return; }
      update.run({ ...park, id: existing.id, ts });
      clearCats.run(existing.id);
      for (const c of cats) addCat.run(existing.id, c);
      result.updated++;
    });
  })();

  return result;
}
