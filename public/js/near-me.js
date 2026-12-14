// Nearest first (SPEC Flow 2): on the plain park list, parks are sorted by distance from where
// you are, and in the city you're in (SPEC Flow 14 "Where you are": St. Pete's list opened in
// Lakeland becomes Lakeland's, unless you said "Not now"). This happens on load; only a real "no"
// from this device stops it (Safari reports "prompt" again even after a yes), and then the list
// stays A–Z. "Sort by nearest" sorts this city's list any time. Without JS the list is A–Z.
// The position goes in the URL to about 100 m and is never stored.
import { findingWhileLocating } from './finding.js';
import { onPage } from './page.js';

const ASKED = 'pp-near-asked';

const remember = () => { try { localStorage.setItem(ASKED, '1'); } catch { /* private mode: ask again next time */ } };
const NO = 'pp-near-no'; // shared with home.js
const saidNo = () => { try { return localStorage.getItem(NO) === '1'; } catch { return false; } };

onPage(() => {
  const button = document.getElementById('near-me');
  const status = document.getElementById('near-me-status');
  const form = button?.closest('form');
  if (!button) return;

  function sortByNearest({ auto = false, permission = null } = {}) {
    status.textContent = auto ? 'Finding the park closest to you…' : 'Finding your location…';
    button.disabled = true;
    const stopFinding = findingWhileLocating(document.querySelector('.explore-list'), 'Finding the park closest to you…', permission);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        remember();
        try { localStorage.removeItem(NO); } catch { /* fine */ }
        if (!form.isConnected) return; // left the page meanwhile
        for (const name of ['lat', 'lng', 'near']) form.querySelector(`input[type=hidden][name=${name}]`)?.remove();
        const add = (name, value) => {
          const input = document.createElement('input');
          input.type = 'hidden';
          input.name = name;
          input.value = typeof value === 'number' ? value.toFixed(3) : value;
          form.append(input);
        };
        add('lat', pos.coords.latitude);
        add('lng', pos.coords.longitude);
        if (auto) add('near', 'auto'); // the list follows you to the city you're in
        form.requestSubmit();
      },
      (err) => {
        remember();
        if (err.code === 1) try { localStorage.setItem(NO, '1'); } catch { /* fine */ }
        stopFinding();
        button.disabled = false;
        // Saying no on load is fine: the full list, quietly. A tap on the button gets the explanation.
        status.textContent = auto ? '' : "We couldn't get your location, so parks are listed A–Z. "
          + 'To sort by distance, allow location access for this site and try again.';
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  }

  // The button is laid out from the first paint when JS runs (.js-only), so it never shifts the page.
  if (!('geolocation' in navigator)) { button.hidden = true; return; }
  if (!form) return;
  button.hidden = false;
  button.addEventListener('click', () => sortByNearest());

  // Only the plain list sorts itself: not a search, a filter, or a list that's already sorted.
  const params = new URLSearchParams(location.search);
  // sort=az: "Clear" after a distance sort means A–Z, so the list doesn't re-sort itself.
  // view: the map was dragged to this city, which mustn't send you back to the one you're in.
  const plain = !['lat', 'lng', 'q', 'cat', 'unvisited', 'saved', 'pals', 'sort', 'view'].some((k) => params.has(k));
  if (plain) {
    const ask = (permission = null) => sortByNearest({ auto: true, permission });
    if (navigator.permissions?.query) {
      navigator.permissions.query({ name: 'geolocation' }).then((p) => {
        if (p.state === 'granted' || (p.state === 'prompt' && !saidNo())) ask(p);
      }).catch(() => { if (!saidNo()) ask(); });
    } else if (!saidNo()) {
      ask();
    }
  }
});
