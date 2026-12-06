// Dev-only: builds seed/cities/lakeland/parks.csv from the City of Lakeland's Parks Finder (the
// ArcGIS layer behind https://lakelandflorida.maps.arcgis.com/apps/instant/nearby/index.html?appid=26fd89dd4a224618b3d31faa94c4408d):
//   node scripts/seed-lakeland.js
// Every place has a pin, address, phone and yes/no amenities. Parks, lake shores, dog parks and
// sports complexes are kept; libraries, cemeteries, the golf course, pools, rental buildings, the
// stadium, the PAL complex (run by the Police Athletic League), Lake Crago's outdoor recreation
// complex (inside Lake Crago Park) and parks not built yet are left out (as in the other packs: places to stamp are parks).
// The layer's "Closure Updates" become a park's closure note (anything but "Open"). Never run in
// production.
import { pathToFileURL } from 'node:url';
import { get, decode, slugify, fixed, writeParksCsv } from './lib/seed-fetch.js';

const LAYER = 'https://services1.arcgis.com/mcbQY5xNGGGM1vBX/arcgis/rest/services/Parks1/FeatureServer/3';
const SITE = 'https://www.lakelandgov.net';
const KEEP = new Set(['Urban Park', 'Scenic Park', 'Neighborhood Park', 'Community Park', 'Dog Park', 'Sports Complex']);
// Kept types that aren't parks to stamp: pools, and the rentals listing at Lake Mirror Community Park.
const SKIP = /\bPool\b|^Lake Mirror Complex$/;
// Typos in the data's addresses.
const NAMES = { "Veteran's Memorial Park": 'Veterans Memorial Park' };
const STREETS = [[/Eddgewood/g, 'Edgewood'], [/Fanklin/g, 'Franklin'], [/Hollinsworth/g, 'Hollingsworth']];
// Yes/no amenity fields (DOGPARK means "dogs welcome", not a dog park, so it isn't one) -> our categories (src/domain/categories.js).
const AMENITIES = {
  PLAYGROUND: 'playground', PICNIC: 'picnic-shelter', HIKING: 'trails', WALKING_JO: 'trails', RESTROOM: 'restrooms',
  TENNIS: 'tennis', PICKLEBALL: 'pickleball', BASKETBALL: 'basketball', SOFTBALL: 'ball-fields', BASEBALL: 'ball-fields',
  SOCCER: 'ball-fields', FOOTBALL: 'ball-fields', SKATEPARK: 'skatepark', SHUFFLEBOA: 'shuffleboard', SWIMMING: 'pool',
  BOATING: 'water-access', HISTORICMA: 'history-nature', BOTANICALG: 'history-nature', PUBLICART: 'history-nature',
};

const phone = (p) => {
  const d = String(p || '').replace(/\D/g, '');
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : '(863) 834-2233';
};
// One form for the City's site: https://www.lakelandgov.net/…
const cityUrl = (u) => {
  const url = String(u || '').trim().replace(/^https?:\/\/(?:www\.)?lakelandgov\.net/i, SITE);
  return /^https:\/\//.test(url) ? url : `${SITE}/parkrec`;
};

/** A "Closure Updates" value as { closure, closure_note }: blank for "Open" (and "Contact …"). */
export function closureFrom(text) {
  const note = decode(String(text || '').replace(/⚠️?/gu, '')).replace(/\s+/g, ' ').trim();
  if (!note || /^open\b|^contact\b/i.test(note)) return { closure: '', closure_note: '' };
  const sentence = note.charAt(0).toUpperCase() + note.slice(1) + (/[.!]$/.test(note) ? '' : '.');
  return { closure: /^(park )?closed\b|\bpark is closed\b/i.test(note) ? 'closed' : 'partial', closure_note: sentence };
}

export function rowsFrom(features) {
  const rows = [];
  for (const f of features) {
    const a = f.attributes;
    const name = NAMES[decode(a.NAME || '')] || decode(a.NAME || '');
    if (!KEEP.has(a.TYPE_FACIL) || SKIP.test(name) || !f.geometry) continue;
    const cats = new Set(Object.entries(AMENITIES).filter(([k]) => a[k] === 'Yes').map(([, c]) => c));
    if (a.TYPE_FACIL === 'Dog Park') cats.add('dog-park');
    if (a.TYPE_FACIL === 'Scenic Park') cats.add('scenic-view');
    if (/\bLake\b|Shore$/.test(name) || a.FISHING === 'Yes' || a.BOATING === 'Yes') cats.add('lake');
    if (/Recreation Complex|Community Center/.test(name)) cats.add('recreation-center');
    let street = decode(a.FULLADDR || '');
    for (const [re, fix] of STREETS) street = street.replace(re, fix);
    rows.push({
      slug: slugify(name), name,
      address: street ? `${street}, Lakeland, FL` : '',
      phone: phone(a.PHONE), lat: fixed(f.geometry.y), lng: fixed(f.geometry.x),
      // Se7en Wetlands and Holloway Park are hundreds of acres; their entrances are the pins.
      checkin_radius_m: (a.PARKAREA || 0) >= 300 ? '600' : '',
      categories: [...cats].sort().join('|'), city_url: cityUrl(a.PARKURL), needs_pin: '0',
      ...closureFrom(a.CLOSURES),
    });
  }
  return rows;
}

async function main() {
  const data = await get(`${LAYER}/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&f=json`, { json: true });
  const rows = rowsFrom(data.features);
  console.log(`${data.features.length} places, ${rows.length} kept`);
  for (const r of rows.filter((x) => x.closure)) console.log(`  ${r.slug} [${r.closure}] ${r.closure_note}`);
  writeParksCsv('lakeland', rows, ['closure', 'closure_note']);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => { console.error(err.message); process.exit(1); });
}
