import { distanceMeters } from './geo.js';
import { CATEGORIES } from './categories.js';

const withCategories = (db, parks) => {
  if (!parks.length) return parks;
  const rows = db.prepare(`SELECT park_id, category FROM park_categories
    WHERE park_id IN (${parks.map(() => '?').join(',')}) ORDER BY category`).all(...parks.map((p) => p.id));
  const byPark = new Map(parks.map((p) => [p.id, []]));
  for (const r of rows) byPark.get(r.park_id).push(r.category);
  return parks.map((p) => ({ ...p, categories: byPark.get(p.id) }));
};

// Cleans the category filter list down to known slugs.
export const cleanCategories = (input) => {
  const list = Array.isArray(input) ? input : input ? [input] : [];
  return [...new Set(list.map(String).filter((c) => Object.hasOwn(CATEGORIES, c)))];
};

// Every park row carries its city's URL key (city_key) so views can link to /<city>/parks/<slug>.
const CITY_KEY = '(SELECT key FROM city_themes WHERE id = p.city_id) AS city_key';

/**
 * Active parks in one city (every city when cityId is null), filtered by name search
 * (case-insensitive substring) and categories (all must match). With `near`, sorted by distance
 * (parks without coordinates last) and each has distance_m.
 */
export function listParks(db, { cityId = null, q = '', categories = [], near = null } = {}) {
  const where = ['p.active = 1'];
  const params = [];
  if (cityId != null) {
    where.push('p.city_id = ?');
    params.push(cityId);
  }
  const query = String(q).trim().slice(0, 100);
  if (query) {
    where.push("p.name LIKE ? ESCAPE '\\'"); // LIKE is case-insensitive for ASCII
    params.push(`%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  }
  for (const c of categories) {
    where.push('EXISTS (SELECT 1 FROM park_categories pc WHERE pc.park_id = p.id AND pc.category = ?)');
    params.push(c);
  }
  const parks = db.prepare(`SELECT p.id, p.city_id, p.slug, p.name, p.address, p.lat, p.lng, p.closure, ${CITY_KEY} FROM parks p
    WHERE ${where.join(' AND ')} ORDER BY p.name COLLATE NOCASE`).all(...params);

  let result = withCategories(db, parks);
  if (near) {
    result = result
      .map((p) => ({ ...p, distance_m: p.lat == null ? null : distanceMeters(near, p) }))
      .sort((a, b) => (a.distance_m ?? Infinity) - (b.distance_m ?? Infinity));
  }
  return result;
}

/** Active parks in a city (every city when cityId is null). */
export const countActiveParks = (db, cityId = null) => (cityId == null
  ? db.prepare('SELECT COUNT(*) FROM parks WHERE active = 1').pluck().get()
  : db.prepare('SELECT COUNT(*) FROM parks WHERE active = 1 AND city_id = ?').pluck().get(cityId));

/** An active park by its slug in a city. Slugs are unique per city, not across cities. */
export function getParkBySlug(db, cityId, slug) {
  const park = db.prepare(`SELECT p.*, ${CITY_KEY} FROM parks p WHERE p.city_id = ? AND p.slug = ? AND p.active = 1`)
    .get(cityId, String(slug));
  return park ? withCategories(db, [park])[0] : null;
}

/** An active park by id (with city_key and categories), or null. */
export function getParkById(db, id) {
  const park = db.prepare(`SELECT p.*, ${CITY_KEY} FROM parks p WHERE p.id = ? AND p.active = 1`).get(id);
  return park ? withCategories(db, [park])[0] : null;
}

/** Active parks with this slug in any city, oldest first (old /parks/:slug links redirect to the first). */
export const parksWithSlug = (db, slug) => db.prepare(`SELECT p.id, p.slug, ${CITY_KEY} FROM parks p
  WHERE p.slug = ? AND p.active = 1 ORDER BY p.id`).all(String(slug));

// Categories that at least one active park in the city has, in display order.
export function categoriesInUse(db, cityId = null) {
  const used = new Set(db.prepare(`SELECT DISTINCT pc.category FROM park_categories pc
    JOIN parks p ON p.id = pc.park_id WHERE p.active = 1 AND (? IS NULL OR p.city_id = ?)`).pluck().all(cityId, cityId));
  return Object.keys(CATEGORIES).filter((c) => used.has(c));
}

/**
 * Card extras for a list of park ids: average rating and count (all ratings count, as on the park
 * page), and the cover photo: the member's own newest photo of the park, whatever its visibility
 * (it's theirs, and only they see it as the cover), else the newest public, unhidden photo.
 * Returns Map<park_id, { rating: { average, count } | null, photoId: number | null }>.
 */
export function parkCardExtras(db, ids, { userId = null } = {}) {
  const out = new Map(ids.map((id) => [id, { rating: null, photoId: null }]));
  if (!ids.length) return out;
  const marks = ids.map(() => '?').join(',');
  for (const r of db.prepare(`SELECT park_id, AVG(stars) AS average, COUNT(*) AS count FROM ratings
    WHERE park_id IN (${marks}) GROUP BY park_id`).all(...ids)) {
    out.get(r.park_id).rating = { average: r.average, count: r.count };
  }
  for (const r of db.prepare(`SELECT park_id, MAX(id) AS id FROM photos
    WHERE park_id IN (${marks}) AND visibility = 'public' AND hidden = 0 GROUP BY park_id`).all(...ids)) {
    out.get(r.park_id).photoId = r.id;
  }
  if (userId) {
    for (const r of db.prepare(`SELECT park_id, MAX(id) AS id FROM photos
      WHERE park_id IN (${marks}) AND user_id = ? AND hidden = 0 GROUP BY park_id`).all(...ids, userId)) {
      out.get(r.park_id).photoId = r.id;
    }
  }
  return out;
}
