// Small map with the park's pin. Leaflet is loaded only on pages that need it.
import { onPage } from './page.js';

async function init(el, keep) {
  const L = await import('/vendor/leaflet/leaflet-src.esm.js');
  if (!el.isConnected) return;
  const lat = Number(el.dataset.lat);
  const lng = Number(el.dataset.lng);
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', `Map showing ${el.dataset.name}`);
  const map = keep(L.map(el, { scrollWheelZoom: false }).setView([lat, lng], 16));
  // Tiles are drawn on <canvas> rather than <img>: a background map tile isn't the page's main
  // content, and as an <img> it became the Largest Contentful Paint on phones (canvas isn't an
  // LCP candidate, as with WebGL maps). They look the same.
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
  new CanvasTiles({
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  L.circleMarker([lat, lng], { radius: 10, color: '#0e2a33', weight: 3, fillColor: '#ff4d88', fillOpacity: 1 })
    .addTo(map)
    .bindTooltip(document.createTextNode(el.dataset.name)); // text, never HTML
}

// Wait for the page to finish loading first, so Leaflet never competes with the page's own content.
const whenLoaded = (fn) => (document.readyState === 'complete' ? fn() : window.addEventListener('load', fn, { once: true }));

onPage(() => {
  const el = document.getElementById('park-map');
  const open = document.querySelector('a.open-maps');
  if (open && el) {
    const href = mapsLink({ lat: el.dataset.lat, lng: el.dataset.lng, name: el.dataset.name });
    if (href) open.href = href;
  }
  if (!el) return null;
  let map = null;
  let io = null;
  let left = false;
  // Start the map only when it scrolls into view: map tiles are large third-party images, and
  // loading them up front made one the page's Largest Contentful Paint on phones.
  const start = () => init(el, (m) => (map = m)).catch(() => { el.textContent = 'Map unavailable.'; });
  whenLoaded(() => {
    if (left) return;
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) { io.disconnect(); start(); }
      }, { rootMargin: '200px' });
      io.observe(el);
    } else start();
  });
  return () => { left = true; io?.disconnect(); map?.remove(); };
});

// "Open in Maps": the phone's own map app. Android hands a geo: link to whichever map app is the
// default; iPhones and iPads open Apple Maps. Elsewhere (and without JS) it stays OpenStreetMap.
export function mapsLink({ lat, lng, name }, ua = navigator.userAgent, touch = navigator.maxTouchPoints) {
  if (/Android/i.test(ua)) return `geo:${lat},${lng}?q=${lat},${lng}(${encodeURIComponent(name)})`;
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && touch > 1)) { // iPadOS says "Macintosh"
    return `https://maps.apple.com/?ll=${lat},${lng}&q=${encodeURIComponent(name)}`;
  }
  return null;
}
