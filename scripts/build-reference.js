// Dev-only: builds the reference lists of US states, counties and municipalities, and the
// parks-source research tracker (top municipalities by population in each state), from the
// Census Bureau's population estimates file:
//   curl -O https://www2.census.gov/programs-surveys/popest/datasets/2020-2025/cities/totals/sub-est2025.csv
//   node scripts/build-reference.js sub-est2025.csv
// Writes research/reference/{states,counties,municipalities}.csv and, only when it doesn't exist
// yet (it holds research by hand), research/parks-sources/tracker.csv. Never run in production.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, stringifyCsv } from '../src/lib/csv.js';

const OUT = path.resolve('research');
const TOP_N = 10;

export const STATE_ABBR = {
  '01': 'AL', '02': 'AK', '04': 'AZ', '05': 'AR', '06': 'CA', '08': 'CO', '09': 'CT', '10': 'DE', '11': 'DC',
  '12': 'FL', '13': 'GA', '15': 'HI', '16': 'ID', '17': 'IL', '18': 'IN', '19': 'IA', '20': 'KS', '21': 'KY',
  '22': 'LA', '23': 'ME', '24': 'MD', '25': 'MA', '26': 'MI', '27': 'MN', '28': 'MS', '29': 'MO', '30': 'MT',
  '31': 'NE', '32': 'NV', '33': 'NH', '34': 'NJ', '35': 'NM', '36': 'NY', '37': 'NC', '38': 'ND', '39': 'OH',
  '40': 'OK', '41': 'OR', '42': 'PA', '44': 'RI', '45': 'SC', '46': 'SD', '47': 'TN', '48': 'TX', '49': 'UT',
  '50': 'VT', '51': 'VA', '53': 'WA', '54': 'WV', '55': 'WI', '56': 'WY',
};

// States where towns and townships are general-purpose governments (the Census Bureau's "strong
// MCD" states), so a township such as Edison, NJ or Hempstead, NY runs its own parks and ranks
// with the cities. Elsewhere townships are minor or rural and are left out.
const TOWNSHIP_STATES = new Set(['09', '23', '25', '26', '27', '33', '34', '36', '42', '44', '50', '55']);
const TOWNSHIP_RE = / (town|township|charter township|plantation)$/;

// "Tampa city" -> "Tampa"; "Indianapolis city (balance)" -> "Indianapolis".
const TYPE_RE = / (city and borough|city|town|township|charter township|village|borough|municipality|plantation|corporation|unified government|consolidated government|metropolitan government|metro government|urban county|city-parish)$/i;
export function shortName(censusName) {
  return censusName.replace(/ \(balance\)$/, '').replace(TYPE_RE, '').replace(/ town$/i, '').trim();
}
export function typeOf(censusName) {
  const m = censusName.replace(/ \(balance\)$/, '').match(TYPE_RE);
  return m ? m[1].toLowerCase() : '';
}

const pop = (r) => Number(r.POPESTIMATE2025 ?? r.POPESTIMATE2024);
const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').replace(/[\s_]+/g, '-').replace(/-+/g, '-');

/** States, counties and municipalities (incorporated places + strong-MCD townships) from the rows. */
export function build(rows) {
  const states = rows.filter((r) => r.SUMLEV === '040' && STATE_ABBR[r.STATE]).map((r) => ({
    state_fips: r.STATE, state_abbr: STATE_ABBR[r.STATE], state: r.NAME, population: pop(r),
  }));
  const counties = rows.filter((r) => r.SUMLEV === '050' && STATE_ABBR[r.STATE]).map((r) => ({
    geoid: r.STATE + r.COUNTY, state_abbr: STATE_ABBR[r.STATE], county: r.NAME, population: pop(r),
  }));
  const countyName = new Map(counties.map((c) => [c.geoid, c.county]));

  // A place's county is the county holding most of its people (summary level 157: place by county).
  const mainCounty = new Map();
  for (const r of rows.filter((x) => x.SUMLEV === '157')) {
    const key = r.STATE + r.PLACE;
    const cur = mainCounty.get(key);
    if (!cur || pop(r) > cur.pop) mainCounty.set(key, { geoid: r.STATE + r.COUNTY, pop: pop(r) });
  }

  const munis = [];
  for (const r of rows.filter((x) => x.SUMLEV === '162' && STATE_ABBR[x.STATE])) {
    const county = mainCounty.get(r.STATE + r.PLACE)?.geoid ?? '';
    munis.push({ geoid: r.STATE + r.PLACE, census_name: r.NAME, county_geoid: county, row: r });
  }
  const seen = new Set(munis.map((m) => m.row.STATE + '|' + m.census_name));
  const cousubs = new Set();
  for (const r of rows.filter((x) => x.SUMLEV === '061' && TOWNSHIP_STATES.has(x.STATE) && x.FUNCSTAT === 'A')) {
    if (!TOWNSHIP_RE.test(r.NAME) || seen.has(r.STATE + '|' + r.NAME)) continue;
    const id = r.STATE + r.COUNTY + r.COUSUB;
    if (cousubs.has(id)) continue;
    cousubs.add(id);
    munis.push({ geoid: id, census_name: r.NAME, county_geoid: r.STATE + r.COUNTY, row: r });
  }

  const municipalities = munis.map((m) => ({
    geoid: m.geoid, state_abbr: STATE_ABBR[m.row.STATE], name: shortName(m.census_name),
    type: typeOf(m.census_name), census_name: m.census_name, county: countyName.get(m.county_geoid) ?? '',
    county_geoid: m.county_geoid, population: pop(m.row), rank_in_state: 0,
  }));
  const byState = Map.groupBy(municipalities, (m) => m.state_abbr);
  for (const list of byState.values()) {
    list.sort((a, b) => b.population - a.population || a.name.localeCompare(b.name));
    list.forEach((m, i) => { m.rank_in_state = i + 1; });
  }
  municipalities.sort((a, b) => a.state_abbr.localeCompare(b.state_abbr) || a.rank_in_state - b.rank_in_state);
  return { states, counties, municipalities };
}

export const TRACKER_COLUMNS = [
  'id', 'state_abbr', 'rank_in_state', 'name', 'type', 'county', 'population', 'geoid',
  'status', 'parks_agency', 'agency_url', 'park_list_url', 'park_page_example', 'data_source_type',
  'data_source_url', 'platform', 'has_coordinates', 'has_amenities', 'est_park_count',
  'blocks_bots', 'existing_script', 'other_agencies', 'researched_on', 'notes',
];

/** One tracker row per top-N municipality in each state, ready for Phase 1 research. */
export function trackerRows(municipalities, topN = TOP_N) {
  return municipalities.filter((m) => m.rank_in_state <= topN).map((m) => ({
    id: `${m.state_abbr.toLowerCase()}-${slug(m.name)}`, state_abbr: m.state_abbr, rank_in_state: m.rank_in_state,
    name: m.name, type: m.type, county: m.county, population: m.population, geoid: m.geoid, status: 'todo',
  }));
}

function write(file, columns, records) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, stringifyCsv(columns, records));
  console.log(`${path.relative(process.cwd(), file)}: ${records.length} rows`);
}

function main() {
  const src = process.argv[2];
  if (!src) throw new Error('Usage: node scripts/build-reference.js <sub-est2025.csv>');
  const { states, counties, municipalities } = build(parseCsv(fs.readFileSync(src, 'latin1')));
  write(path.join(OUT, 'reference/states.csv'), ['state_fips', 'state_abbr', 'state', 'population'], states);
  write(path.join(OUT, 'reference/counties.csv'), ['geoid', 'state_abbr', 'county', 'population'], counties);
  write(path.join(OUT, 'reference/municipalities.csv'),
    ['geoid', 'state_abbr', 'rank_in_state', 'name', 'type', 'census_name', 'county', 'county_geoid', 'population'],
    municipalities);
  const tracker = path.join(OUT, 'parks-sources/tracker.csv');
  if (fs.existsSync(tracker)) console.log(`${path.relative(process.cwd(), tracker)}: kept (holds research)`);
  else write(tracker, TRACKER_COLUMNS, trackerRows(municipalities));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
