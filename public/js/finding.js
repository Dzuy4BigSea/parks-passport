// "Finding the park closest to you…": while the page waits for your location, a little map with a
// magnifying glass searching it sits on top of the list, and the list underneath is dimmed and can't
// be tapped (so nobody picks the first park before the list re-sorts). Shared by the park list
// (near-me.js) and the home page (home.js). Screen readers hear the page's own status line; with
// reduced motion the glass stays still.
import { on, onLeave } from './page.js';

const MAP = `<svg class="finding-map" viewBox="0 0 160 112" aria-hidden="true" focusable="false">
  <rect x="2" y="2" width="156" height="108" rx="18" fill="var(--sand-2)"/>
  <path d="M2 74c30-6 52 10 80 2s50-22 76-14" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"/>
  <path d="M56 2c-4 30 10 52 4 108M112 2c6 26-8 48 2 108" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/>
  <ellipse cx="128" cy="30" rx="18" ry="11" fill="var(--aqua)" opacity=".55"/>
  <path d="M18 22c8-8 24-6 28 2s-2 18-14 18-20-12-14-20z" fill="var(--aqua-ink)" opacity=".35"/>
  <path d="M74 84c8-6 22-4 26 4s-4 16-14 15-18-11-12-19z" fill="var(--aqua-ink)" opacity=".35"/>
  <circle cx="124" cy="88" r="10" fill="var(--aqua-ink)" opacity=".35"/>
  <g class="finding-pins" fill="var(--pink)">
    <path d="M32 34c0-4 3-7 6-7s6 3 6 7c0 5-6 10-6 10s-6-5-6-10z"/>
    <path d="M84 92c0-4 3-7 6-7s6 3 6 7c0 5-6 10-6 10s-6-5-6-10z"/>
    <path d="M118 84c0-4 3-7 6-7s6 3 6 7c0 5-6 10-6 10s-6-5-6-10z"/>
  </g>
  <g class="finding-glass">
    <circle cx="80" cy="52" r="17" fill="rgba(255,255,255,.45)" stroke="var(--ink)" stroke-width="5"/>
    <path d="M92 64l14 14" stroke="var(--ink)" stroke-width="7" stroke-linecap="round"/>
    <path d="M71 45a11 11 0 0 1 9-4" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>
  </g>
</svg>`;

/** Shows the finder at the top of `area` (the list) and dims the rest; returns a function that undoes it. */
export function showFinding(area, text) {
  if (!area || area.querySelector(':scope > .finding')) return () => {};
  const box = document.createElement('div');
  box.className = 'finding';
  box.setAttribute('aria-hidden', 'true'); // the page's status line says it
  box.innerHTML = MAP;
  const p = document.createElement('p');
  p.className = 'finding-text';
  p.textContent = text;
  box.append(p);
  const under = [...area.children];
  for (const c of under) c.inert = true;
  area.classList.add('is-finding');
  document.documentElement.classList.add('pp-finding'); // the status line goes visually quiet (CSS)
  area.setAttribute('aria-busy', 'true');
  area.prepend(box);
  return () => {
    box.remove();
    for (const c of under) c.inert = false;
    area.classList.remove('is-finding');
    document.documentElement.classList.remove('pp-finding');
    area.removeAttribute('aria-busy');
  };
}

/**
 * The finder for one location request. With `permission` (a PermissionStatus) still at "prompt", it
 * waits until you allow location, so it never sits over the list while the browser's question is
 * open. Returns stop(): call it when the request fails. It also stops by itself after 20 seconds and
 * when the page comes back from the back/forward cache.
 */
export function findingWhileLocating(area, text, permission = null) {
  let undo = null;
  let stopped = false;
  const show = () => { if (!stopped && !undo) undo = showFinding(area, text); };
  const stop = () => { stopped = true; clearTimeout(cap); undo?.(); undo = null; };
  const cap = setTimeout(stop, 20000);
  if (!permission || permission.state === 'granted') show();
  else permission.addEventListener?.('change', () => { if (permission.state === 'granted') show(); });
  on(window, 'pageshow', (e) => { if (e.persisted) stop(); });
  onLeave(stop); // its class on <html> outlives the page with Turbo
  return stop;
}
