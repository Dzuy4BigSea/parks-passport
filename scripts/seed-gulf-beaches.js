// Dev-only: builds seed/cities/gulf-beaches/parks.csv from Pinellas County's park points layer
// (every park in the county, tagged with the city or town that runs it):
//   node scripts/seed-gulf-beaches.js
// The Gulf Beaches pack is the beach cities and towns from Pass-a-Grille to Belleair Beach, plus
// Gulfport and South Pasadena on the bay side. Its parks are the ones the layer puts in those
// municipalities (not a map box: St. Pete's rough box covers several of them): each town's own
// parks ("Managed by the City of Treasure Island") and the County's beach accesses there ("Managed by
// Pinellas County"). A park within 250 m of one another pack already has is a duplicate and is left
// out. Never run in production.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { get, decode, slugify, fixed, writeParksCsv } from './lib/seed-fetch.js';
import { parseCsv } from '../src/lib/csv.js';
import { distanceMeters } from '../src/domain/geo.js';

const LAYER = 'https://services.arcgis.com/f5HgUpxURgEzTccH/arcgis/rest/services/Pinellas_Park_Points/FeatureServer/0';
const KEY = 'gulf-beaches';
const CITIES_DIR = path.join(import.meta.dirname, '..', 'seed', 'cities');
const DUPLICATE_M = 250;
// The layer's municipality -> how it's named and who runs its parks.
export const TOWNS = {
  'St Pete Beach': { place: 'St. Pete Beach', manager: 'the City of St. Pete Beach' },
  'Treasure Island': { place: 'Treasure Island', manager: 'the City of Treasure Island' },
  'Madeira Beach': { place: 'Madeira Beach', manager: 'the City of Madeira Beach' },
  'Redington Beach': { place: 'Redington Beach', manager: 'the Town of Redington Beach' },
  'North Redington Beach': { place: 'North Redington Beach', manager: 'the Town of North Redington Beach' },
  'Redington Shores': { place: 'Redington Shores', manager: 'the Town of Redington Shores' },
  'Indian Shores': { place: 'Indian Shores', manager: 'the Town of Indian Shores' },
  'Indian Rocks Beach': { place: 'Indian Rocks Beach', manager: 'the City of Indian Rocks Beach' },
  'Belleair Beach': { place: 'Belleair Beach', manager: 'the City of Belleair Beach' },
  Gulfport: { place: 'Gulfport', manager: 'the City of Gulfport' },
  'South Pasadena': { place: 'South Pasadena', manager: 'the City of South Pasadena' },
};
// Names that only make sense inside their town, and spelling fixes.
const NAMES = {
  'Nature Park': 'Redington Shores Nature Park', 'Town Park': 'Redington Beach Town Park',
  "Veteran's Park": 'Veterans Park', 'Mclaughlin Park': 'McLaughlin Park',
  'Indian Shores / Tiki Gardens Beach Access': 'Tiki Gardens Beach Access',
  'Pass A Grille Park': 'Pass-a-Grille Park', 'St Pete Beach Access': 'St. Pete Beach Access',
  'Park Blvd Boat Ramp Park': 'Park Boulevard Boat Ramp', 'Vina Del Mar Park': 'Vina del Mar Park',
};
// Not a park to stamp: a lone tennis court.
const SKIP = new Set(['Tennis Court']);
// The County's beach access pages moved from pinellascounty.org to pinellas.gov.
const COUNTY_PAGES = {
  'Madeira Beach Access': 'madeira-beach-access', 'Redington Shores Beach Access': 'redington-shores-beach-access',
  'Tiki Gardens Beach Access': 'indian-shores-tiki-gardens-beach-access', 'St. Pete Beach Access': 'st-pete-beach-access',
  'Park Boulevard Boat Ramp': 'park-boulevard-boat-ramp', 'Indian Rocks Beach Access': 'indian-rocks-beach-access',
};
// Yes/no amenity fields -> our categories (src/domain/categories.js).
const AMENITIES = {
  RESTROOM: 'restrooms', PICNIC: 'picnic-shelter', PLAYGROUND: 'playground', HIKING: 'trails', BOATING: 'water-access',
  BASKETBALL: 'basketball', TENNISCOURTS: 'tennis', SOCCER: 'ball-fields', BASEBALL: 'ball-fields', SKATEPARKAREA: 'skatepark',
  OUTDOORFITNESSAREA: 'fitness', RECREATIONCENTER: 'recreation-center', DOGPARKAREA: 'dog-park', SHUFFLEBOARD: 'shuffleboard',
};

const https = (u) => String(u || '').trim().replace(/^http:\/\//, 'https://');

/** Every pack's parks except this one: [{ key, slug, name, lat, lng }]. */
function otherParks() {
  return fs.readdirSync(CITIES_DIR).filter((k) => k !== KEY && fs.existsSync(path.join(CITIES_DIR, k, 'city.json'))).flatMap((key) =>
    fs.readdirSync(path.join(CITIES_DIR, key)).filter((f) => /^([a-z0-9-]+-)?parks\.csv$/.test(f))
      .flatMap((f) => parseCsv(fs.readFileSync(path.join(CITIES_DIR, key, f), 'utf8')))
      .filter((r) => r.lat).map((r) => ({ key, slug: r.slug, name: r.name, lat: +r.lat, lng: +r.lng })));
}

export function rowsFrom(features, others = []) {
  const rows = [];
  for (const f of features) {
    const a = f.attributes;
    const town = TOWNS[a.MUNICIPALTY];
    const raw = decode(a.NAME || '');
    const name = NAMES[raw] || raw;
    if (!town || !f.geometry || !['City', 'County'].includes(a.DESIGNATION) || SKIP.has(raw)) continue;
    const pin = { lat: f.geometry.y, lng: f.geometry.x };
    const slug = slugify(name);
    const dupe = others.find((o) => distanceMeters(pin, o) <= DUPLICATE_M) || rows.find((r) => r.slug === slug);
    if (dupe) { console.log(`  skip ${name} (${a.MUNICIPALTY}): ${dupe.key || KEY} has ${dupe.name}`); continue; }
    const county = a.DESIGNATION === 'County';
    const cats = new Set(Object.entries(AMENITIES).filter(([k]) => a[k] === 'Yes').map(([, c]) => c));
    if (/Beach/.test(a.PARK_TYPE || '') || /Beach (Park|Access|Pavilion|Waterfront)\b/.test(name)) cats.add('beach'); // Gulfport's beach is its waterfront complex
    if (a.PARK_TYPE === 'Boat Ramp Park') cats.add('water-access');
    if (a.PARK_TYPE === 'Nature Park' || /Habitat|Preserve/.test(name)) cats.add('history-nature');
    const street = decode(a.FULLADDR || '');
    rows.push({
      slug, name, address: street ? `${street}, ${town.place}, FL` : '', phone: '',
      lat: fixed(pin.lat), lng: fixed(pin.lng), checkin_radius_m: '', categories: [...cats].sort().join('|'),
      city_url: county && COUNTY_PAGES[name] ? `https://pinellas.gov/${COUNTY_PAGES[name]}/` : https(a.PARKURL),
      needs_pin: '0', managed_by: county ? 'Pinellas County' : town.manager,
    });
  }
  return rows;
}

async function main() {
  const data = await get(`${LAYER}/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&f=json`, { json: true });
  const rows = rowsFrom(data.features, otherParks());
  console.log(`${data.features.length} places in the county, ${rows.length} in the Gulf Beaches`);
  writeParksCsv(KEY, rows, ['managed_by']);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => { console.error(err.message); process.exit(1); });
}
