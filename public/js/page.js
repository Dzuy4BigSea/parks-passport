// Page setup that works with Turbo (docs/native-apps.md, M54) and without it.
//
// With Turbo, moving between pages swaps <body> without reloading, and an ES module runs once per
// visit to the site, not once per page. So a page script puts its setup in onPage(init): it runs
// for the page that's showing and again for every page after it (once per <body>), and anything it
// hangs on window or document is undone with onLeave(fn), or added with on(), before the next page.
// Setup must not assume its elements exist: it also runs on pages that don't have them.

let ready = document.body; // modules are deferred, so the first page is parsed by now
let leaving = [];
let inside = false; // reached this page by moving around inside the site (a Turbo visit)
const inits = [];
const lateInits = [];

const safely = (fn) => { try { return fn(); } catch (err) { console.error(err); return null; } };

/**
 * Runs init() for this page and each later one; it may return a cleanup function. { late: true }
 * runs it after the others, as a script listed after the page's own would run on a full load
 * (with Turbo, setups run in the order their scripts first loaded, which can be any page's).
 */
export function onPage(init, { late = false } = {}) {
  let ranOn = null;
  const run = () => {
    if (ranOn === document.body) return;
    ranOn = document.body;
    const cleanup = safely(init);
    if (typeof cleanup === 'function') leaving.push(cleanup);
  };
  (late ? lateInits : inits).push(run);
  if (ready === document.body) run();
}

/** Runs fn when this page is left for another one. */
export function onLeave(fn) { leaving.push(fn); }

/** addEventListener that's removed when this page is left. */
export function on(target, type, fn, opts) {
  target.addEventListener(type, fn, opts);
  onLeave(() => target.removeEventListener(type, fn, opts));
}

/** Goes to a URL: a Turbo visit when Turbo is here, else a normal page load. */
export function visit(url, { replace = false } = {}) {
  const href = String(url);
  if (window.Turbo?.visit) window.Turbo.visit(href, replace ? { action: 'replace' } : {});
  else if (replace) window.location.replace(href);
  else window.location.assign(href);
}

/** True when this page was reached from another page of the site (a link, a form, the back button). */
export function cameFromInside() {
  if (inside) return true;
  try { return new URL(document.referrer).origin === window.location.origin; } catch { return false; }
}

document.addEventListener('turbo:visit', () => { inside = true; });
document.addEventListener('turbo:before-render', () => {
  ready = null;
  const done = leaving;
  leaving = [];
  for (const fn of done) safely(fn);
});
// A form whose answer was a redirect to a #section (…?logged=1#activities) loses the section on the
// way (Turbo uses fetch), so the server left it in a short-lived cookie (src/app.js): go there, as
// the browser would have.
function jumpToSection() {
  const id = /(?:^|;\s*)pp_jump=([A-Za-z][\w-]*)/.exec(document.cookie)?.[1];
  if (!id) return;
  document.cookie = 'pp_jump=; Path=/; Max-Age=0; SameSite=Lax';
  if (window.location.hash) return;
  history.replaceState(history.state, '', `#${id}`);
  document.getElementById(id)?.scrollIntoView();
}

// A script this visit to the site hasn't needed before is added by Turbo as the page goes in and runs
// when it has loaded, maybe after turbo:load. Setup waits for those, so every page sets up in one
// go, in one order (late ones last), however it was reached.
const loaded = new WeakSet(document.querySelectorAll('script[src]'));
const markLoaded = (e) => { if (e.target instanceof HTMLScriptElement) loaded.add(e.target); };
document.addEventListener('load', markLoaded, true);
document.addEventListener('error', markLoaded, true);
function newScriptsLoaded() {
  const waiting = [...document.head.querySelectorAll('script[type="module"][src]')].filter((el) => !loaded.has(el));
  if (!waiting.length) return null;
  const each = waiting.map((el) => new Promise((done) => {
    el.addEventListener('load', done, { once: true });
    el.addEventListener('error', done, { once: true });
  }));
  return Promise.race([Promise.all(each), new Promise((done) => { setTimeout(done, 3000); })]);
}

function setUp() {
  ready = document.body;
  for (const run of [...inits, ...lateInits]) run();
  jumpToSection(); // after the page is set up, as the browser does
}

document.addEventListener('turbo:load', () => {
  const waiting = newScriptsLoaded();
  if (!waiting) { setUp(); return; }
  const body = document.body;
  waiting.then(() => { if (document.body === body) setUp(); });
});
