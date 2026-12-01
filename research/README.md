# Parks data research

Where every US city's park list lives, so new city packs (SPEC Flow 14) can be seeded the way
St. Pete, Tampa, Bend and the others were. Research only: nothing here is loaded by the app.

## Reference lists (`reference/`)

Built from the Census Bureau's Vintage 2025 population estimates (July 1, 2025):

```bash
curl -O https://www2.census.gov/programs-surveys/popest/datasets/2020-2025/cities/totals/sub-est2025.csv
node scripts/build-reference.js sub-est2025.csv
```

| File | Rows | What |
|---|---|---|
| `states.csv` | 51 | 50 states + DC (no territories) |
| `counties.csv` | 3,144 | Every county and county-equivalent (parishes, boroughs, independent cities) |
| `municipalities.csv` | 27,843 | Every incorporated place, plus towns and townships in the 12 states where those are real local governments (CT, ME, MA, MI, MN, NH, NJ, NY, PA, RI, VT, WI). `rank_in_state` is by 2025 population; `county` is the county holding most of its people |

Unincorporated communities (Census "CDPs") aren't listed: their parks belong to the county.
Two cases where the list doesn't match how parks are run:
- **Hawaii** has no incorporated cities except Urban Honolulu. Parks are run by its four counties
  (Honolulu, Hawaii, Maui, Kauai): research those instead.
- **DC** is one city: Washington (DPR, plus National Park Service land).

## The tracker (`parks-sources/tracker.csv`)

One row per municipality being researched: the top 10 by population in each state to start
(492 rows). `build-reference.js` writes it only if it doesn't exist, so research is never
overwritten. Add rows (more cities, counties) by hand with the same columns.

| Column | Meaning |
|---|---|
| `id` | `<state>-<name-slug>`, a future pack key candidate |
| `status` | `todo` → `found` (Phase 1 done from search only) → `verified` (pages opened and checked) → `extracting` → `done` (pack exists); or `blocked` / `skip` with a note |
| `parks_agency` | Who runs the parks: usually the city's department, but sometimes a separate district (Chicago Park District, Bend Park & Recreation District) or the county (Hawaii, many small towns) |
| `agency_url` | Home page of that agency |
| `park_list_url` | The page that lists every park (directory, finder, A–Z list) |
| `park_page_example` | One park's own page, to show the URL pattern and what each page holds |
| `data_source_type` | Best machine-readable source, from the list below |
| `data_source_url` | Its URL (layer query endpoint, dataset page, API) |
| `platform` | Site software if known: `civicplus`, `granicus-opencities`, `drupal`, `wordpress`, `arcgis-hub`, `socrata`, `custom`, … |
| `has_coordinates` | `y` (the source gives lat/lng), `address` (geocode needed), `n` |
| `has_amenities` | `y` if amenities (playground, restrooms, …) are listed per park |
| `est_park_count` | Rough count of parks |
| `blocks_bots` | `y` if plain requests are refused (Cloudflare, Akamai): needs a real browser, like Clearwater |
| `existing_script` | A script in `scripts/` that already handles this site's shape (`seed-civicplus.js`, `seed-tampa.js` for ArcGIS layers, …) |
| `other_agencies` | County, state or regional parks inside the city worth a separate pack |
| `researched_on` | Date (YYYY-MM-DD) |
| `notes` | Anything else: quirks, duplicates, what to skip |

`data_source_type`, best first:
1. `arcgis-layer`: an official ArcGIS feature layer of parks (points or polygons), queryable as
   GeoJSON. Must be published by the city or its agency, not a copy by someone else.
2. `open-data`: a CSV/JSON dataset on the city's open data portal (Socrata, CKAN, ArcGIS Hub).
3. `html-markers`: a park finder page whose HTML or JSON carries every park with coordinates.
4. `civicplus-facilities`: CivicPlus "Facilities" directory (`/Facilities?clear=False`): the
   pattern `seed-civicplus.js` reads.
5. `html-list`: a list of park pages with addresses but no coordinates (geocode needed).
6. `pdf`: only a PDF map or list.
7. `none`: nothing usable found.

## Phase 1: find the pages

For each `todo` row, most populous state first:
1. Search for the city's parks and recreation department (watch for separate park districts).
2. Find the page listing every park and one park's own page.
3. Look for a machine-readable source: the city's open data portal or GIS site, or ArcGIS
   Online (`https://www.arcgis.com/sharing/rest/search?f=json&q=parks <city> type:"Feature Service"`,
   then keep only layers owned by the city's own organization).
4. Fill the row, set `status` to `found` (search only) or `verified` (pages opened), and date it.

Opening the pages themselves needs network access to each city's site. Run this research in a
cloud session on the `parks-passport-research` environment (open network). The main
`parks-passport` environment allows only listed hosts, so there Phase 1 can use web search only.

### Results (2026-12-01)

All 492 rows researched (one agent per state). 450 `verified`, 15 `found`, 23 `blocked`, 4
`done` (existing packs). Best sources: ArcGIS layer 306, HTML list 76, CivicPlus Facilities 59,
HTML markers 26, open data 6, PDF 5, none 14. 301 of the 306 layers answered a count query
afterwards. 375 rows have a checked, machine-readable source with coordinates; 248 of those also
list amenities. About 80 cities' parks are run by someone other than the city (park districts,
counties, boroughs): see `parks_agency`. Many layers mix in other things (county or state parks,
schools, boat ramps): `notes` says what to filter on.

## Phase 2: extract the parks

Top 10 cities in each state, the `verified` rows with the best `data_source_type` first. Each
city becomes a pack in `seed/cities/<key>/` with a seed script (or a reused one) that writes
`parks.csv`, as described in SPEC Flow 14 and the root `CLAUDE.md`.
