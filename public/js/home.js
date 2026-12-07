// Home page and your location (SPEC Flow 14 "Where you are", Flow 2 nearest first).
// Opening the site ("/"): if the site may already use your location, the page reloads with your
// position so it opens in the city nearest you, with "Closest new parks" measured from where you
// are. Otherwise the browser asks; if you say no, home stays as it was and we don't ask again. A city's own page
// (/st-pete) never moves by itself. "Use my location" does the same on demand.
// Moving around inside the site (the logo, "Done") isn't opening it, so a link from one of our own
// pages never moves you. The position goes in the URL for that page only, to about 100 m, and is
// never stored.
import { findingWhileLocating } from './finding.js';
import { onPage, visit, cameFromInside } from './page.js';

const ASKED = 'pp-near-asked';
const remember = () => { try { localStorage.setItem(ASKED, '1'); } catch { /* private mode: ask again next time */ } };
// Only a real "no" from this device stops opening in the city you're in. Being asked before isn't
// one (the park list asks too), nor is a timeout; and Safari, home-screen apps above all, reports
// "prompt" again on later opens even after a yes, so "prompt" means try.
const NO = 'pp-near-no';
const saidNo = () => { try { return localStorage.getItem(NO) === '1'; } catch { return false; } };

onPage(() => {
  const button = document.getElementById('home-locate');
  const status = document.getElementById('home-locate-status');
  const main = document.getElementById('main');

  function locate({ auto = false, permission = null } = {}) {
    if (status) status.textContent = 'Finding parks near you…';
    if (button) button.disabled = true;
    // Over "Closest new parks" for members; over the page for visitors (it may switch city).
    const stopFinding = findingWhileLocating(document.querySelector('.home-near') || main, 'Finding parks near you…', permission);
    navigator.geolocation.getCurrentPosition((pos) => {
      remember();
      try { localStorage.removeItem(NO); } catch { /* fine */ }
      if (!main?.isConnected) return; // left the page meanwhile
      const url = new URL(window.location.href);
      url.searchParams.set('lat', pos.coords.latitude.toFixed(3));
      url.searchParams.set('lng', pos.coords.longitude.toFixed(3));
      if (auto) visit(url, { replace: true });
      else {
        url.hash = 'near-h';
        visit(url);
      }
    }, (err) => {
      remember();
      if (err.code === 1) try { localStorage.setItem(NO, '1'); } catch { /* fine */ }
      stopFinding();
      if (button) button.disabled = false;
      // Saying no on load is fine: home as it was, quietly. A tap on the button gets the explanation.
      if (status) status.textContent = auto ? '' : "We couldn't get your location. Allow location for this site and try again.";
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
  }

  if (button && !('geolocation' in navigator)) button.hidden = true;
  button?.addEventListener('click', () => locate());

  const params = new URLSearchParams(window.location.search);
  if (window.location.pathname === '/' && 'geolocation' in navigator && !params.has('lat') && !params.has('city') && !cameFromInside()) {
    if (navigator.permissions?.query) {
      navigator.permissions.query({ name: 'geolocation' }).then((p) => {
        if (p.state === 'granted' || (p.state === 'prompt' && !saidNo())) locate({ auto: true, permission: p });
      }).catch(() => { if (!saidNo()) locate({ auto: true }); });
    } else if (!saidNo()) {
      locate({ auto: true });
    }
  }
});
