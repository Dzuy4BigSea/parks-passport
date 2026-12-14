// Explore page enhancements: the parks map beside the list (phones: a Map/List toggle with a
// swipeable card strip), list <-> map highlighting, and filters that apply as soon as they change.
// Without JS the page is a plain list with a GET search form.
import { onPage, visit } from './page.js';

const wide = window.matchMedia('(min-width: 1024px)');
const whenLoaded = (fn) => (document.readyState === 'complete' ? fn() : window.addEventListener('load', fn, { once: true }));
const CITY_ZOOM = 11; // closer than this, the map is looking at a city rather than a region

// Back or Forward onto a city the map switched to in place (switchTo, below): load that page for
// real. Turbo restores its own history entries but only takes over one it didn't make, without
// showing its page. Not for an in-page link like #main. Kept for the whole visit to the site, since
// Back can reach such an entry from any page. shownPath follows each page as it's shown, not as its
// scripts set up, which can be later.
let shownPath = location.pathname;
document.addEventListener('turbo:render', () => { shownPath = location.pathname; });
addEventListener('popstate', (e) => { if (!e.state?.turbo && location.pathname !== shownPath) location.reload(); });

onPage(() => {
  const root = document.querySelector('.explore');
  const mapEl = document.getElementById('explore-map');
  let list = document.querySelector('.explore-list .park-list');
  const form = document.querySelector('.explore-bar');
  const toggle = document.getElementById('map-toggle');
  if (!root && !form) return null;

  // Filters apply shortly after a change, so several can be ticked in a row (the Search button stays
  // for typing and for no-JS; submitting by hand cancels the pending one).
  let pending = null;
  form?.addEventListener('change', (e) => {
    if (!e.target.matches('input[type=checkbox]')) return;
    clearTimeout(pending);
    pending = setTimeout(() => (form.requestSubmit ? form.requestSubmit() : form.submit()), 700);
  });
  form?.addEventListener('submit', () => clearTimeout(pending));

  let parks = mapEl ? JSON.parse(mapEl.dataset.parks || '[]') : [];
  const near = mapEl?.dataset.near ? JSON.parse(mapEl.dataset.near) : null;
  const view = (() => {
    const [lat, lng, zoom] = (new URLSearchParams(location.search).get('view') || '').split(',').map(Number);
    return [lat, lng, zoom].every(Number.isFinite) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng, zoom } : null;
  })();
  let cards = new Map();
  let map = null;
  let L = null;
  let left = false;
  const markers = new Map();
  let active = null;
  // Arrived by dragging the map here: the phone card strip doesn't pan it away until you swipe.
  let holdView = Boolean(view);

  function setActive(slug, { from } = {}) {
    if (active === slug) return;
    if (active) { markers.get(active)?.getElement()?.classList.remove('is-active'); cards.get(active)?.classList.remove('is-active'); }
    active = slug;
    const m = markers.get(slug);
    const card = cards.get(slug);
    m?.getElement()?.classList.add('is-active');
    m?.setZIndexOffset(1000);
    card?.classList.add('is-active');
    if (from === 'pin' && card) card.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest', inline: 'center' });
    if (from === 'strip' && m && map && !holdView) map.panTo(m.getLatLng(), { animate: true });
  }

  let loading = null;
  function initMap() {
    if (map || !mapEl || !parks.length) return Promise.resolve();
    loading ||= drawMap();
    return loading;
  }

  async function drawMap() {
    L = await import('/vendor/leaflet/leaflet-src.esm.js');
    if (left) return;
    mapEl.setAttribute('role', 'region');
    mapEl.setAttribute('aria-label', 'Map of the parks in this list');
    map = L.map(mapEl, { scrollWheelZoom: wide.matches, zoomControl: true, attributionControl: true });
    // Tiles drawn on <canvas> so a map tile is never the page's Largest Contentful Paint (see park-map.js).
    const CanvasTiles = L.GridLayer.extend({
      createTile(coords, done) {
        const size = this.getTileSize();
        const tile = document.createElement('canvas');
        tile.width = size.x;
        tile.height = size.y;
        const img = new Image();
        img.onload = () => { tile.getContext('2d').drawImage(img, 0, 0, size.x, size.y); done(null, tile); };
        img.onerror = (err) => done(err, tile);
        img.src = `https://tile.openstreetmap.org/${coords.z}/${coords.x}/${coords.y}.png`;
        return tile;
      },
    });
    new CanvasTiles({ maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);

    addOwnPins();

    if (near) {
      L.circleMarker([near.lat, near.lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#5b4bd6', fillOpacity: 1, className: 'you-are-here' })
        .addTo(map).bindTooltip('You are here');
    }
    if (view) {
      map.setView([view.lat, view.lng], view.zoom);
    } else if (near) {
      const closest = parks.slice(0, 6).map((p) => [p.lat, p.lng]);
      map.fitBounds(L.latLngBounds([[near.lat, near.lng], ...closest]), { padding: [40, 40], maxZoom: 15 });
    } else {
      map.fitBounds(L.latLngBounds(parks.map((p) => [p.lat, p.lng])), { padding: [24, 24], maxZoom: 15 });
    }
    // The move that ends a drag, once it has glided to a stop (inertia); zooming alone doesn't count.
    let dragged = false;
    map.on('dragstart', () => { dragged = true; });
    map.on('moveend', () => { if (dragged) { dragged = false; followMap(); } });
    map.on('moveend', () => { clearTimeout(othersSoon); othersSoon = setTimeout(showOthers, 250); });
    showOthers();
  }

  // This list's own pins (teal, or checked when stamped). Redrawn when the list becomes another city's.
  function addOwnPins() {
    for (const m of markers.values()) m.remove();
    markers.clear();
    active = null;
    for (const p of parks) {
      const icon = L.divIcon({
        className: `pin xpin ${p.stamped ? 'pin-stamped' : 'pin-unstamped'}`,
        // Small dots for parks still to find, checked stamps for the ones you have. Every pin keeps a
        // 24 px target (WCAG 2.2); the dot is drawn inside it.
        html: p.stamped ? '✓' : '<span class="xpin-dot"></span>', iconSize: [24, 24], iconAnchor: [12, 12],
      });
      // Pins are a pointer shortcut: every park is also a card link in the list beside the map (the
      // equivalent control WCAG 2.5.8 allows), so they stay out of the tab order where 102 pins would
      // be a keyboard trap and too crowded at city zoom.
      const m = L.marker([p.lat, p.lng], { icon, title: `${p.name}: ${p.stamped ? 'stamped' : 'not yet'}`, alt: p.name, riseOnHover: true, keyboard: false }).addTo(map);
      // Popup built from text nodes only: park names are never treated as HTML.
      const box = document.createElement('div');
      box.className = 'map-pop';
      if (p.area) { const a = document.createElement('p'); a.className = 'map-pop-area'; a.textContent = p.area; box.append(a); }
      const link = document.createElement('a');
      link.href = p.url;
      link.textContent = p.name;
      box.append(link);
      const meta = document.createElement('p');
      meta.textContent = [p.stamped ? '✓ Stamped' : 'Not stamped yet', p.travel].filter(Boolean).join(' · ');
      box.append(meta);
      m.bindPopup(box, { closeButton: false, offset: [0, -6] });
      m.on('click', () => setActive(p.slug, { from: 'pin' }));
      markers.set(p.slug, m);
    }
  }

  // Zillow-style: wherever the map goes, every city's parks in view get pins (GET /city/parks), so
  // dragging St. Pete's map north shows Clearwater's parks right away. They're a softer color than
  // this list's own pins and open the park in its city. Zoomed out past a region, they're cleared.
  const OTHERS_ZOOM = 9;
  const others = new Map(); // park url -> marker
  let othersSoon = null;
  let othersAsk = null;

  function otherPin(p) {
    const icon = L.divIcon({
      className: `pin xpin xpin-other ${p.stamped ? 'pin-stamped' : 'pin-unstamped'}`,
      html: p.stamped ? '✓' : '<span class="xpin-dot"></span>', iconSize: [24, 24], iconAnchor: [12, 12],
    });
    const m = L.marker([p.lat, p.lng], { icon, title: `${p.name} (${p.city}): ${p.stamped ? 'stamped' : 'not yet'}`, alt: p.name, riseOnHover: true, keyboard: false, zIndexOffset: -500 });
    const box = document.createElement('div');
    box.className = 'map-pop';
    const area = document.createElement('p');
    area.className = 'map-pop-area';
    area.textContent = p.city;
    const link = document.createElement('a');
    link.href = p.url;
    link.textContent = p.name;
    box.append(area, link);
    if (p.stamped !== undefined) { const meta = document.createElement('p'); meta.textContent = p.stamped ? '✓ Stamped' : 'Not stamped yet'; box.append(meta); }
    return m.bindPopup(box, { closeButton: false, offset: [0, -6] });
  }

  async function showOthers() {
    othersAsk?.abort();
    if (left || !map) return;
    if (map.getZoom() < OTHERS_ZOOM) { for (const m of others.values()) m.remove(); others.clear(); return; }
    const b = map.getBounds().pad(0.1);
    othersAsk = new AbortController();
    try {
      const q = new URLSearchParams({ minLat: b.getSouth().toFixed(3), maxLat: b.getNorth().toFixed(3), minLng: b.getWest().toFixed(3), maxLng: b.getEast().toFixed(3), from: location.pathname.split('/')[1] });
      const res = await fetch(`/city/parks?${q}`, { signal: othersAsk.signal, headers: { Accept: 'application/json' } });
      const { parks: found } = await res.json();
      if (left) return;
      const keep = new Set(found.map((p) => p.url));
      for (const [url, m] of others) if (!keep.has(url)) { m.remove(); others.delete(url); }
      for (const p of found) if (!others.has(p.url)) others.set(p.url, otherPin(p).addTo(map));
    } catch { /* aborted by the next move, or offline: the pins stay as they were */ }
  }

  // Drag the map out of this city and onto another city's parks (north from St. Pete to Clearwater)
  // and the list becomes that city's, with the map left where you put it: no "Search this area"
  // button to press. Only a drag does it (not zooming), at city zoom, when the map's center is on
  // another city's parks and this city has none close by (GET /city/at decides, from every park, so
  // overlapping packs like Gulfport's parks inside St. Pete don't flip). Over open water, or zoomed
  // out, the list stays as it is.
  let asking = null;

  async function followMap() {
    const c = map.getCenter();
    const zoom = map.getZoom();
    asking?.abort();
    if (zoom < CITY_ZOOM) return;
    asking = new AbortController();
    try {
      const res = await fetch(`/city/at?lat=${c.lat.toFixed(3)}&lng=${c.lng.toFixed(3)}&from=${encodeURIComponent(location.pathname.split('/')[1])}`, { signal: asking.signal, headers: { Accept: 'application/json' } });
      const { city } = await res.json();
      if (left || !city || location.pathname === city.url) return;
      // A fresh list: the search, filters and distance sort were for the city you left (and could
      // leave the new one empty, with no map to keep dragging).
      await switchTo(city, `${city.url}?view=${c.lat.toFixed(4)},${c.lng.toFixed(4)},${zoom}`, asking.signal);
    } catch { /* aborted by the next move, or offline: the list stays */ }
  }

  // The list becomes another city's without reloading the page: the map stays exactly as it is (no
  // blank box while a page loads) and only its dots change, the new city's turning from grey to its
  // own. The new city's page is fetched and its list, heading, search bar, header, tab bar, footer,
  // colors and title are put in place, and the address changes (Back reloads the city you left). If
  // anything goes wrong it falls back to opening the page.
  const swapIn = (doc, selector) => {
    const now = document.querySelector(selector);
    const next = doc.querySelector(selector);
    if (now && next) now.replaceWith(document.importNode(next, true));
    else if (now) now.remove();
  };
  async function switchTo(city, url, signal) {
    let doc;
    try {
      // X-Soft-Nav: the server keeps team messages, badges and queued events for the next real page.
      const res = await fetch(url, { signal, headers: { Accept: 'text/html', 'X-Soft-Nav': '1' } });
      if (!res.ok) throw new Error(String(res.status));
      doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    } catch (err) {
      if (err.name !== 'AbortError' && !left) visit(url);
      return;
    }
    if (left) return;
    const nextMap = doc.getElementById('explore-map');
    const nextForm = doc.querySelector('.explore-bar');
    if (!nextMap || !nextForm) { visit(url); return; }
    history.pushState({ soft: true }, '', url);
    shownPath = location.pathname;
    document.title = doc.title;
    for (const sel of ['.site-header .brand', '.site-nav', '.tabbar', '.site-footer', '.explore-head .page-head', '.explore-list']) swapIn(doc, sel);
    const accents = (d) => [...d.head.querySelectorAll('style')].find((el) => el.textContent.includes('--city-accent'));
    if (accents(doc)) accents(document)?.replaceWith(document.importNode(accents(doc), true));
    // The search bar: the new city's fields, keeping the live "Sort by nearest" button and status.
    const button = document.getElementById('near-me');
    const status = document.getElementById('near-me-status');
    form.action = nextForm.getAttribute('action');
    form.replaceChildren(...[...nextForm.childNodes].map((n) => document.importNode(n, true)));
    if (button) form.querySelector('#near-me')?.replaceWith(button);
    if (status) {
      form.querySelector('#near-me-status')?.replaceWith(status);
      status.textContent = `Now showing ${city.name} parks.`;
    }
    list = document.querySelector('.explore-list .park-list');
    parks = JSON.parse(nextMap.dataset.parks || '[]');
    holdView = true;
    bindCards();
    addOwnPins();
    showOthers();
  }

  // Card hover/focus lights up its pin (desktop list beside the map). Run again for a new list.
  function bindCards() {
    cards = new Map([...(list?.querySelectorAll('.park-card') || [])].map((c) => [c.dataset.slug, c]));
    for (const [slug, card] of cards) {
      card.addEventListener('mouseenter', () => map && setActive(slug));
      card.addEventListener('focusin', () => map && setActive(slug));
    }
    if (stripObserver) {
      stripObserver.disconnect();
      observeStrip();
    }
  }

  // Phones: Map/List toggle. In map view the list becomes a swipeable strip over the map, and the
  // card centred in the strip lights up its pin.
  let stripObserver = null;
  function observeStrip() {
    stripObserver = new IntersectionObserver((entries) => {
      const hit = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (hit && root.classList.contains('show-map')) setActive(hit.target.dataset.slug, { from: 'strip' });
    }, { root: list, threshold: [0.6] });
    for (const card of cards.values()) stripObserver.observe(card);
    list?.addEventListener('scroll', () => { holdView = false; }, { once: true, passive: true });
  }
  function setMapView(on) {
    root.classList.toggle('show-map', on);
    toggle.setAttribute('aria-pressed', String(on));
    toggle.querySelector('span').textContent = on ? 'List' : 'Map';
    if (on) {
      initMap().then(() => {
        map?.invalidateSize();
        if (map && !stripObserver && 'IntersectionObserver' in window) observeStrip();
      }).catch(() => { mapEl.textContent = 'Map unavailable.'; });
    }
  }
  bindCards();
  if (toggle && mapEl && parks.length) {
    toggle.hidden = false;
    toggle.addEventListener('click', () => setMapView(!root.classList.contains('show-map')));
    // Arrived by dragging the map here: keep showing the map on phones too.
    if (view && !wide.matches) setMapView(true);
  }

  // Desktop: start the map once the page has loaded, so it never competes with the list.
  whenLoaded(() => {
    const go = () => { if (!left && wide.matches) initMap().catch(() => { mapEl.textContent = 'Map unavailable.'; }); };
    if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 1500 }); else setTimeout(go, 200);
  });
  const onWide = () => { if (wide.matches) { root?.classList.remove('show-map'); initMap().then(() => map?.invalidateSize()); } };
  wide.addEventListener?.('change', onWide);

  return () => {
    left = true;
    clearTimeout(pending);
    clearTimeout(othersSoon);
    othersAsk?.abort();
    asking?.abort();
    wide.removeEventListener?.('change', onWide);
    stripObserver?.disconnect();
    map?.remove();
  };
});
