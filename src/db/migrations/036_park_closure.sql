-- Whether a park is closed or partly closed (e.g. after a storm): 'closed', 'partial' or NULL (open),
-- with a short note from the park's own page. Shown on the park's card and its page; admins change
-- it in the park form or a CSV. Check-ins and badges are unaffected.
ALTER TABLE parks ADD COLUMN closure TEXT;
ALTER TABLE parks ADD COLUMN closure_note TEXT;

-- Asheville's parks still marked on the City's own pages after Tropical Storm Helene (Nov 2026).
-- The same values are in seed/cities/asheville/parks.csv for new databases.
UPDATE parks SET closure = 'closed', closure_note = 'Closed since Tropical Storm Helene, with the stretch of French Broad River Greenway through it. A temporary dog park is open in Aston Park.'
  WHERE slug = 'french-broad-river-park' AND city_id IN (SELECT id FROM city_themes WHERE key = 'asheville');
UPDATE parks SET closure = 'partial', closure_note = 'Since Tropical Storm Helene, the playground, courts, skating rink and sports field are closed. The picnic shelter, lawn, velodrome and greenway are open.'
  WHERE slug = 'carrier-park' AND city_id IN (SELECT id FROM city_themes WHERE key = 'asheville');
UPDATE parks SET closure = 'partial', closure_note = 'Since Tropical Storm Helene, the outdoor pool, playground and restrooms are closed. The basketball court and river access for fishing are open.'
  WHERE slug = 'recreation-park' AND city_id IN (SELECT id FROM city_themes WHERE key = 'asheville');
UPDATE parks SET closure = 'partial', closure_note = 'Since Tropical Storm Helene, the dog park is closed. A temporary dog park is open in Riverbend Park.'
  WHERE slug = 'azalea-park' AND city_id IN (SELECT id FROM city_themes WHERE key = 'asheville');
UPDATE parks SET closure = 'partial', closure_note = 'The section through French Broad River Park is closed after Tropical Storm Helene. The rest of the greenway is open.'
  WHERE slug = 'french-broad-river-greenway' AND city_id IN (SELECT id FROM city_themes WHERE key = 'asheville');
UPDATE parks SET closure = 'partial', closure_note = 'Partly reopened after Tropical Storm Helene: some trails and the disc golf course are open, and hazards remain. Follow posted signs.'
  WHERE slug = 'richmond-hill-park' AND city_id IN (SELECT id FROM city_themes WHERE key = 'asheville');
