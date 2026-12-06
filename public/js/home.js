// Home page and your location (SPEC Flow 14 "Where you are", Flow 2 nearest first).
// Opening the site ("/"): if the site may already use your location, the page reloads with your
// position so it opens in the city nearest you, with "Closest new parks" measured from where you
// are; if you've never been asked, the browser asks once (remembered on this device, shared with the
// park list); if you say no, home stays as it was and we don't ask again. A city's own page
// (/st-pete) never moves by itself. "Use my location" does the same on demand.
// Moving around inside the site (the logo, "Done") isn't opening it, so a link from one of our own
// pages never moves you. The position goes in the URL for that page only, to about 100 m, and is
// never stored.
const button = document.getElementById('home-locate');
const status = document.getElementById('home-locate-status');
const ASKED = 'pp-near-asked';
const remember = () => { try { localStorage.setItem(ASKED, '1'); } catch { /* private mode: ask again next time */ } };
const asked = () => { try { return localStorage.getItem(ASKED) === '1'; } catch { return false; } };
// Allowed before on this device: Safari can report "prompt" again on a later open, so ask anyway.
const OK = 'pp-near-ok';
const allowed = () => { try { return localStorage.getItem(OK) === '1'; } catch { return false; } };

function locate({ auto = false } = {}) {
  if (status) status.textContent = 'Finding parks near you…';
  if (button) button.disabled = true;
  navigator.geolocation.getCurrentPosition((pos) => {
    remember();
    try { localStorage.setItem(OK, '1'); } catch { /* fine */ }
    const url = new URL(window.location.href);
    url.searchParams.set('lat', pos.coords.latitude.toFixed(3));
    url.searchParams.set('lng', pos.coords.longitude.toFixed(3));
    if (auto) window.location.replace(url);
    else {
      url.hash = 'near-h';
      window.location.assign(url);
    }
  }, () => {
    remember();
    try { localStorage.removeItem(OK); } catch { /* fine */ }
    if (button) button.disabled = false;
    // Saying no on load is fine: home as it was, quietly. A tap on the button gets the explanation.
    if (status) status.textContent = auto ? '' : "We couldn't get your location. Allow location for this site and try again.";
  }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
}

if (button && !('geolocation' in navigator)) button.hidden = true;
button?.addEventListener('click', () => locate());

const params = new URLSearchParams(window.location.search);
const fromHere = (() => { try { return new URL(document.referrer).origin === window.location.origin; } catch { return false; } })();
if (window.location.pathname === '/' && 'geolocation' in navigator && !params.has('lat') && !params.has('city') && !fromHere) {
  if (navigator.permissions?.query) {
    navigator.permissions.query({ name: 'geolocation' }).then((p) => {
      if (p.state === 'granted') locate({ auto: true }); // allowed before: no prompt
      else if (p.state === 'prompt' && (!asked() || allowed())) locate({ auto: true }); // never asked: ask once
    }).catch(() => { if (!asked()) locate({ auto: true }); });
  } else if (!asked()) {
    locate({ auto: true });
  }
}
