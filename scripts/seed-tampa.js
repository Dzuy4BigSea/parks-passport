// Dev-only: builds seed/cities/tampa/parks.csv from the City of Tampa's Parks Finder (the ArcGIS
// layer behind https://tampa.maps.arcgis.com/apps/dashboards/024f9ab76a3948c0bf0ac3bc74644aba):
//   node scripts/seed-tampa.js
// Every place has a pin, address, phone and yes/no amenities. Parks, beaches, trails, sports
// complexes, gardens and historic sites are kept; recreation centers, pools, golf courses,
// cemeteries, marinas, museums and the zoo are left out (as in the other packs: places to stamp
// are parks). A place at the same address as one already kept, and within 100 m of it, is the same
// place (a park's name wins over its trailhead's). Never run in production.
import { pathToFileURL } from 'node:url';
import { get, decode, slugify, fixed, writeParksCsv } from './lib/seed-fetch.js';
import { distanceMeters } from '../src/domain/geo.js';

const LAYER = 'https://arcgis.tampagov.net/arcgis/rest/services/Parks/Parks/FeatureServer/0';
const PHONE = '(813) 274-8615'; // Tampa Parks & Recreation
const KEEP = new Set(['Park', 'Sports Complex / Ball Fields', 'Trail / Trailhead', 'Beach', 'Arboretum / Botanical Garden', 'Playground',
  'Historic Site / Point of Interest']);
const TRAIL_RADIUS_M = 300;
const SAME_PLACE_M = 100;
// Yes/no amenity fields -> our categories (src/domain/categories.js).
const AMENITIES = {
  PLAYGROUND: 'playground', SHELTERS: 'picnic-shelter', IMPROVEDTRAILS: 'trails', NATURALTRAILS: 'trails', BALLFIELDS: 'ball-fields',
  ATHLETICFIELD: 'ball-fields', BASKETCOURTS: 'basketball', RESTROOMS: 'restrooms', TENNIS: 'tennis', PICKLECOURT: 'pickleball',
  BOATRAMP: 'water-access', CANOELAUNCH: 'water-access', POOL: 'pool', SPLASHPAD: 'pool', DOGPARK: 'dog-park', DOGBEACH: 'dog-park',
  SKATEPARK: 'skatepark', BEACH: 'beach', SHUFFLECOURTS: 'shuffleboard', OUTDOORFITNESS: 'fitness', COMMUNITYCENTER: 'recreation-center',
};

export function rowsFrom(features) {
  const kept = [];
  // Parks before trails etc., so a park keeps its name when a trailhead shares its address.
  const ordered = [...features].sort((x, y) => Number(y.attributes.FEATURECODE === 'Park') - Number(x.attributes.FEATURECODE === 'Park'));
  for (const f of ordered) {
    const a = f.attributes;
    if (!KEEP.has(a.FEATURECODE) || a.PARKSTATUS !== 'Open' || !f.geometry) continue;
    const pin = { lat: f.geometry.y, lng: f.geometry.x };
    const name = decode(a.NAME || '');
    const addr = String(a.FULLADDR || '').trim().toLowerCase();
    if (!name || (addr && kept.some((k) => k.addr === addr && distanceMeters(pin, k.pin) <= SAME_PLACE_M))) continue;
    const cats = new Set(Object.entries(AMENITIES).filter(([k]) => a[k] === 'Yes').map(([, c]) => c));
    if (/Historic|Arboretum|Botanical/.test(a.FEATURECODE)) cats.add('history-nature');
    if (a.FEATURECODE === 'Trail / Trailhead') cats.add('trails');
    // One domain for the City's site (the data mixes tampagov.net and tampa.gov).
    const url = String(a.PARKURL || '').trim().replace(/^https?:\/\/(?:www\.)?tampagov\.net/, 'https://www.tampa.gov');
    // 275-8615 is a typo in the data for Parks & Recreation's 274-8615.
    const digits = String(a.PHONE || '').replace(/\D/g, '').replace(/^8132758615$/, '8132748615');
    kept.push({
      pin, addr, slug: slugify(name), name,
      address: a.FULLADDR ? `${decode(a.FULLADDR)}, Tampa, FL ${a.ZIPCODE || ''}`.trim() : '',
      phone: digits.length === 10 ? `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}` : PHONE,
      lat: fixed(pin.lat), lng: fixed(pin.lng), checkin_radius_m: a.FEATURECODE === 'Trail / Trailhead' ? String(TRAIL_RADIUS_M) : '',
      categories: [...cats].sort().join('|'), city_url: /^https:\/\//.test(url) ? url : 'https://www.tampa.gov/parks-and-recreation', needs_pin: '0',
    });
  }
  // Two places with the same name (e.g. a park and its trailhead): keep the slugs unique.
  const seen = new Map();
  for (const r of kept) {
    const n = (seen.get(r.slug) || 0) + 1;
    seen.set(r.slug, n);
    if (n > 1) r.slug = `${r.slug}-${n}`;
  }
  return kept.map(({ pin: _pin, addr: _addr, ...r }) => r);
}

async function main() {
  const data = await get(`${LAYER}/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&f=json`, { json: true });
  const rows = rowsFrom(data.features);
  console.log(`${data.features.length} places, ${rows.length} kept`);
  writeParksCsv('tampa', rows);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => { console.error(err.message); process.exit(1); });
}
