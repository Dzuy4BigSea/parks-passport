// Dev-only: builds the parks.csv of four Pinellas County city packs from Pinellas County's park
// points layer (every park in the county, tagged with the city that runs it):
//   node scripts/seed-pinellas-cities.js
// Largo, Pinellas Park, Seminole and Safety Harbor. Each pack is that city's own parks (the layer's
// municipality, designation "City"), checked against the City's own park list (largo.com's facilities
// directory, myseminole.com/347/Parks, Safety Harbor's park directory; Pinellas Park's park map).
// The County parks in these cities are already in the app (Eagle Lake, John S. Taylor and Philippe
// in Clearwater; Lake Seminole in St. Pete; Walsingham and the Largo campus in the Pinellas pack),
// so they stay where members stamped them: a park within 250 m of one another pack already has is a
// duplicate and is left out. Never run in production.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { get, decode, slugify, fixed, writeParksCsv } from './lib/seed-fetch.js';
import { parseCsv } from '../src/lib/csv.js';
import { distanceMeters } from '../src/domain/geo.js';

const LAYER = 'https://services.arcgis.com/f5HgUpxURgEzTccH/arcgis/rest/services/Pinellas_Park_Points/FeatureServer/0';
const CITIES_DIR = path.join(import.meta.dirname, '..', 'seed', 'cities');
const DUPLICATE_M = 250;
// The layer's municipality -> the pack, how the town is named and who runs its parks.
export const PACKS = {
  Largo: { key: 'largo', place: 'Largo', manager: 'the City of Largo' },
  'Pinellas Park': { key: 'pinellas-park', place: 'Pinellas Park', manager: 'the City of Pinellas Park' },
  Seminole: { key: 'seminole', place: 'Seminole', manager: 'the City of Seminole' },
  'Safety Harbor': { key: 'safety-harbor', place: 'Safety Harbor', manager: 'the City of Safety Harbor' },
};
// The names the Cities use on their own park lists.
const NAMES = {
  'Bayhead Action Park / Dog Bone Run': 'Bayhead Action Park & Dog Bone Run',
  'Bonner Nature Park': 'John R. Bonner Nature Park',
  'McGough Nature Park': 'George C. McGough Nature Park',
  'Highland Complex Park': 'Highland Recreation Complex',
  'Broderick Park & Recreation Center': 'Broderick Park',
  'Dr Mel J Dinsmore Park': 'Dr. Mel J. Dinsmore Park',
  'Freedom Lake Park & Dog Park': 'Freedom Lake Park',
  'Helen S Howarth Park & Equestrian Trail & Dog Park': 'Helen S. Howarth Park',
  'Baranoff Park/ Art Park': 'Baranoff Park & Art Park',
  'Marina Park / Veterans Memorial Park': "Veterans Memorial Park & Marina", // the pier; the City's name
  'Largo Soccer Complex': 'Belcher Soccer Complex',
  'Bayshore Linear Greenway Recreational Trail': 'Bayshore Linear Greenway',
  'Seminole Water Front Park': 'Waterfront Park',
  'Seminole Tennis Club Park': 'Tennis Club Park',
};
// What the layer's name drops (the dog parks and the equestrian trail are part of these parks).
const EXTRA = {
  'Freedom Lake Park & Dog Park': ['dog-park', 'lake'], 'Helen S Howarth Park & Equestrian Trail & Dog Park': ['dog-park', 'trails'],
  'Bayhead Action Park / Dog Bone Run': ['dog-park'], 'Northeast Park and Paw Place': ['dog-park'],
  'Bayshore Linear Greenway Recreational Trail': ['trails', 'scenic-view'], 'Marina Park / Veterans Memorial Park': ['water-access', 'scenic-view'],
  'Seminole Tennis Club Park': ['tennis'],
};
// Seminole's park pages moved; its parks list is one page.
const URLS = { seminole: 'https://www.myseminole.com/347/Parks', 'Belcher Soccer Complex': 'https://www.largo.com/facility_detail_T64_R81.php' };
// Yes/no amenity fields -> our categories (src/domain/categories.js).
const AMENITIES = {
  RESTROOM: 'restrooms', PICNIC: 'picnic-shelter', PLAYGROUND: 'playground', HIKING: 'trails', BOATING: 'water-access',
  BASKETBALL: 'basketball', TENNISCOURTS: 'tennis', SOCCER: 'ball-fields', BASEBALL: 'ball-fields', SKATEPARKAREA: 'skatepark',
  OUTDOORFITNESSAREA: 'fitness', RECREATIONCENTER: 'recreation-center', DOGPARKAREA: 'dog-park', SHUFFLEBOARD: 'shuffleboard',
};

// Largo's park pages are on largo.com (the layer has the old cms7.revize.com host).
const pageUrl = (u) => {
  const s = String(u || '').trim().replace(/^http:\/\//, 'https://');
  const largo = s.match(/facility_detail_T\d+_R\d+\.php/);
  return largo ? `https://www.largo.com/${largo[0]}` : s;
};

/** Every pack's parks except these four: [{ key, slug, name, lat, lng }]. */
function otherParks() {
  const ours = new Set(Object.values(PACKS).map((p) => p.key));
  return fs.readdirSync(CITIES_DIR).filter((k) => !ours.has(k) && fs.existsSync(path.join(CITIES_DIR, k, 'city.json'))).flatMap((key) =>
    fs.readdirSync(path.join(CITIES_DIR, key)).filter((f) => /^([a-z0-9-]+-)?parks\.csv$/.test(f))
      .flatMap((f) => parseCsv(fs.readFileSync(path.join(CITIES_DIR, key, f), 'utf8')))
      .filter((r) => r.lat).map((r) => ({ key, slug: r.slug, name: r.name, lat: +r.lat, lng: +r.lng })));
}

/** Rows per pack key: { largo: [...], ... }. */
export function rowsFrom(features, others = []) {
  const out = Object.fromEntries(Object.values(PACKS).map((p) => [p.key, []]));
  for (const f of features) {
    const a = f.attributes;
    const pack = PACKS[a.MUNICIPALTY];
    if (!pack || !f.geometry || a.DESIGNATION !== 'City') continue;
    const raw = decode(a.NAME || '');
    const name = NAMES[raw] || raw;
    const pin = { lat: f.geometry.y, lng: f.geometry.x };
    const slug = slugify(name);
    const rows = out[pack.key];
    const dupe = others.find((o) => distanceMeters(pin, o) <= DUPLICATE_M) || rows.find((r) => r.slug === slug);
    if (dupe) { console.log(`  skip ${name} (${a.MUNICIPALTY}): ${dupe.key || pack.key} has ${dupe.name}`); continue; }
    const cats = new Set(Object.entries(AMENITIES).filter(([k]) => a[k] === 'Yes').map(([, c]) => c));
    for (const c of EXTRA[raw] || []) cats.add(c);
    if (a.PARK_TYPE === 'Nature Park' || /Nature|Preserve/.test(name)) cats.add('history-nature');
    if (/Lake/.test(name) && a.MUNICIPALTY !== 'Largo') cats.add('lake'); // Largo's Lake Villa Park is a street name
    const street = decode(a.FULLADDR || '');
    rows.push({
      slug, name, address: street ? `${street}, ${pack.place}, FL` : '', phone: '',
      lat: fixed(pin.lat), lng: fixed(pin.lng), checkin_radius_m: '', categories: [...cats].sort().join('|'),
      city_url: URLS[pack.key] || URLS[name] || pageUrl(a.PARKURL), needs_pin: '0', managed_by: pack.manager,
    });
  }
  return out;
}

async function main() {
  const data = await get(`${LAYER}/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&f=json`, { json: true });
  const packs = rowsFrom(data.features, otherParks());
  for (const [key, rows] of Object.entries(packs)) {
    console.log(`${key}: ${rows.length} parks`);
    writeParksCsv(key, rows, ['managed_by']);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => { console.error(err.message); process.exit(1); });
}
