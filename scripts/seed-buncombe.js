// Dev-only: builds the Buncombe County, NC parks (SPEC Flow 14):
//   node scripts/seed-buncombe.js
// buncombenc.gov blocks automated clients, so this reads the county's own GIS layer instead
// ("Parks And Rec Points", published by Buncombe County on ArcGIS Online): every recreation site
// in the county with who runs it (PROGRAM) and yes/no amenities. Kept: the county's parks (river
// parks, community parks, Lake Julian, the Sports Park, nature preserves). Left out: schools,
// colleges, pools, community centers, golf, and City of Asheville parks the county shares.
// Like Pinellas: a park inside a city pack's map area goes in that city's
// buncombe-county-parks.csv (imported once, adding missing parks), the rest make the Buncombe County
// pack (seed/cities/buncombe/). A park within 250 m of one the pack has is left out. Never run in production.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { get, decode, slugify, fixed, inBounds } from './lib/seed-fetch.js';
import { stringifyCsv, parseCsv } from '../src/lib/csv.js';
import { PARK_CSV_COLUMNS } from '../src/domain/csv-import.js';
import { distanceMeters } from '../src/domain/geo.js';

const LAYER = 'https://services6.arcgis.com/VLA0ImJ33zhtGEaP/arcgis/rest/services/ParksAndRecPoints_gdb/FeatureServer/0';
const COUNTY_KEY = 'buncombe';
const COUNTY_PACKS = new Set(['pinellas', 'buncombe', 'florida-state-parks']); // a city pack wins over these
const CITIES_DIR = path.join(import.meta.dirname, '..', 'seed', 'cities');
const PHONE = '(828) 250-4260'; // Buncombe County Recreation Services
const URL = 'https://www.buncombenc.gov/346/Parks-Sports-Facilities';
const DUPLICATE_M = 250;
// Not a park to stamp: schools and colleges, pools, centers, golf, stadiums and fields the city runs,
// the WNC Nature Center (a zoo), and Lake Julian's second access point (one stamp per place).
const NOT_A_PARK = /School|College|UNCA|Tech$|Pool$|Center$|Golf|Stadium|McCormick|St\. Genevieve|Aston Park|^Nature Center|Gashes Creek|Backside/;

// County parks the layer doesn't mark "county" (Bent Creek Community Park has PROGRAM "0").
const ALSO_COUNTY = new Set(['Bent Creek Community Park']);

// Yes/no (1/0) amenity fields -> our categories (src/domain/categories.js).
const AMENITIES = {
  PLAYGROUND: 'playground', PICNIC: 'picnic-shelter', HIKING: 'trails', WALKING_PATH: 'trails', BIKING: 'trails',
  SOFTBALL: 'ball-fields', SOCCER: 'ball-fields', FOOTBALL: 'ball-fields', BASKETBALL: 'basketball', TENNIS: 'tennis',
  RIVER_ACCESS: 'water-access', BOATING: 'water-access', SWIMMING_POOL: 'pool', DOG_PARK: 'dog-park', SKATE_PARK: 'skatepark',
  SHUFFLEBOARD: 'shuffleboard', RESTROOM: 'restrooms',
};

/** The pack whose map area holds the pin: a city before a county, the nearest center among equals. */
function packFor(pin, packs) {
  const inside = packs.filter((p) => inBounds(p.bounds, pin))
    .sort((a, b) => Number(a.county) - Number(b.county) || distanceMeters(pin, a.center) - distanceMeters(pin, b.center));
  return inside[0] || null;
}

function packs() {
  return fs.readdirSync(CITIES_DIR).filter((k) => fs.existsSync(path.join(CITIES_DIR, k, 'city.json'))).map((key) => {
    const dir = path.join(CITIES_DIR, key);
    const b = JSON.parse(fs.readFileSync(path.join(dir, 'city.json'), 'utf8')).bounds;
    const parks = fs.readdirSync(dir).filter((f) => /^([a-z0-9-]+-)?parks\.csv$/.test(f) && f !== 'buncombe-county-parks.csv' && !(key === COUNTY_KEY && f === 'parks.csv'))
      .flatMap((f) => parseCsv(fs.readFileSync(path.join(dir, f), 'utf8'))).filter((r) => r.lat)
      .map((r) => ({ slug: r.slug, name: r.name, lat: +r.lat, lng: +r.lng }));
    return { key, county: COUNTY_PACKS.has(key), bounds: b, center: b.center || { lat: (b.minLat + b.maxLat) / 2, lng: (b.minLng + b.maxLng) / 2 }, parks };
  });
}

/** The county's parks from the layer's features. */
export function countyParks(features) {
  const seen = new Set();
  return features.map((f) => ({ ...f.attributes, lat: f.geometry?.y, lng: f.geometry?.x }))
    .filter((a) => (a.PROGRAM === 'county' || ALSO_COUNTY.has(a.FACILITY)) && a.lat && !NOT_A_PARK.test(a.FACILITY))
    .filter((a) => !seen.has(a.FACILITY) && seen.add(a.FACILITY))
    .map((a) => {
      const name = decode(a.FACILITY).replace(/^Charles D Owen Park$/, 'Charles D. Owen Park').replace(/^Cane Creek Pool and Fields$/, 'Cane Creek Park');
      const cats = new Set(Object.entries(AMENITIES).filter(([k]) => Number(a[k]) === 1).map(([, c]) => c));
      if (/\bLake\b/.test(name)) cats.add('lake');
      if (/River Park/.test(name)) cats.add('water-access');
      if (/Preserve/.test(name)) { cats.add('trails'); cats.add('history-nature'); }
      const street = decode(String(a.Address || '').split('\n')[0]).replace(/\.$/, '').trim();
      return {
        slug: slugify(name), name, address: street && street !== 'null' ? `${street}, Buncombe County, NC` : 'Buncombe County, NC', phone: PHONE,
        lat: fixed(a.lat), lng: fixed(a.lng), checkin_radius_m: '', categories: [...cats].sort().join('|'), city_url: URL, needs_pin: '0',
      };
    });
}

async function main() {
  const data = await get(`${LAYER}/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&f=json`, { json: true });
  const rows = countyParks(data.features);
  const all = packs();
  const out = new Map();
  for (const r of rows) {
    const pin = { lat: +r.lat, lng: +r.lng };
    const pack = packFor(pin, all) || all.find((p) => p.key === COUNTY_KEY);
    const placed = (out.get(pack.key) || []).map((x) => ({ ...x, lat: +x.lat, lng: +x.lng }));
    const dupe = [...pack.parks, ...placed].find((x) => x.slug === r.slug || distanceMeters(pin, x) <= DUPLICATE_M);
    if (dupe) { console.log(`${r.slug.padEnd(30)} skip: ${pack.key} already has ${dupe.name}`); continue; }
    console.log(`${r.slug.padEnd(30)} -> ${pack.key}`);
    out.set(pack.key, [...(out.get(pack.key) || []), pack.key === COUNTY_KEY ? r : { ...r, managed_by: 'Buncombe County' }]);
  }
  for (const [key, list] of out) {
    const own = key === COUNTY_KEY;
    const file = path.join(CITIES_DIR, key, own ? 'parks.csv' : 'buncombe-county-parks.csv');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    list.sort((a, b) => a.slug.localeCompare(b.slug));
    fs.writeFileSync(file, stringifyCsv(own ? PARK_CSV_COLUMNS : [...PARK_CSV_COLUMNS, 'managed_by'], list));
    console.log(`Wrote ${list.length} rows to ${path.relative(process.cwd(), file)}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => { console.error(err.message); process.exit(1); });
}
