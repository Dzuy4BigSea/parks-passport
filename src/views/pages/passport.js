import { weekCard } from '../activities.js';
import { adCard } from '../ads.js';
import { tierOf } from '../../domain/group-goals.js';
import { avatar } from '../avatar.js';
import { WEEKLY_GOALS } from '../../domain/activities.js';
import { html } from '../html.js';
import { badgeArt } from '../badge-art.js';
import { csrfField } from '../forms.js';
import { METHOD_LABELS } from '../../domain/visits.js';
import { formatDate, localDate } from '../../domain/time.js';
import { VISIBILITY_LABELS } from '../../domain/visibility.js';
import { collections, motifForPark } from '../../domain/city.js';
import { motifIcon } from '../motif.js';
import { ICONS } from '../icons.js';
import { nextUpCards, streakText } from '../nextup.js';
import { cityPath, parkPath } from '../urls.js';
import { saveButton } from '../save-button.js';
import { spreadStamp, monthDay } from '../postmark.js';

// A stamp page (SPEC Flow 6, redesigned): earned parks are dated postmarks; unstamped parks are
// faint outlines waiting to be filled, so the page reads as progress, not as a list of misses.
function stampTile(p, theme, i) {
  return html`<li class="stamp${p.first_visit ? ' is-stamped' : ''}" style="--i:${i}">
      <a href="${parkPath(p)}">
        ${p.first_visit
    ? html`<span class="seal" aria-hidden="true">${motifIcon(motifForPark(theme, p.slug))}<span class="seal-date">${monthDay(p.first_visit)}</span></span>`
    : html`<span class="seal-slot" aria-hidden="true"></span>`}
        <span class="stamp-name">${p.name}</span>
        <span class="stamp-date">${p.first_visit ? html`<span class="visually-hidden">Stamped ${shortDate(p.first_visit)}</span>` : html`<span class="visually-hidden">Not yet</span>`}</span>
      </a>
    </li>`;
}

// A neighborhood: a page that folds. Ones you've started are open; the rest show their count.
function collectionSection(g, theme, open) {
  const pct = Math.round((g.stamped / g.total) * 100);
  const done = g.stamped === g.total;
  return html`<details class="collection${done ? ' is-complete' : ''}"${open ? html` open` : ''}>
  <summary class="collection-head">
    <span class="ring ring-sm" style="--p:${pct}" aria-hidden="true"><strong>${g.stamped}</strong></span>
    <h3 id="col-${g.slug}">${g.name}</h3>
    <span class="collection-sub">${done ? 'Collection complete! 🎉' : `${g.stamped} of ${g.total} stamped · ${g.total - g.stamped} to discover`}</span>
  </summary>
  <ul class="stamp-grid">${g.parks.map((p, i) => stampTile(p, theme, i))}</ul>
</details>`;
}

const shortDate = (ymd) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
};

function badgeCard(b) {
  if (b.state === 'earned') {
    return html`<li class="badge earned${b.serial ? ' is-holo' : ''}">
  ${b.serial ? html`<span class="holo-foil" aria-hidden="true"></span><span class="badge-serial">#${b.serial}${b.limited_count ? html`<span class="visually-hidden"> of ${b.limited_count}</span><span aria-hidden="true">/${b.limited_count}</span>` : ''}</span>` : ''}
  ${badgeArt(b.art)}
  <span class="badge-name">${b.name}</span>
  <span class="badge-meta">${b.serial ? `${b.limited_count ? `Limited edition #${b.serial} of ${b.limited_count}` : `No. ${b.serial}`} · ` : ''}Earned ${formatDate(localDate(new Date(b.awarded_at)))}</span>
  ${b.description ? html`<span class="badge-desc">${b.description}</span>` : ''}
</li>`;
  }
  if (b.state === 'known') {
    const pct = b.target ? Math.round((b.progress / b.target) * 100) : 0;
    return html`<li class="badge known">
  ${badgeArt(b.art)}
  <span class="badge-name">${b.name}</span>
  <span class="badge-desc">${b.description}</span>
  ${b.target ? html`<span class="badge-meta">${b.progress} / ${b.target} ${b.unit}</span>
  <span class="bar" role="progressbar" aria-label="${b.name} progress" aria-valuemin="0" aria-valuemax="${b.target}" aria-valuenow="${b.progress}"><span style="width:${pct}%"></span></span>` : html`<span class="badge-meta">Not earned yet</span>`}
</li>`;
  }
  return html`<li class="badge mystery">
  <span class="badge-art" aria-hidden="true">?</span>
  <span class="badge-name">${b.state === 'lucky' ? 'Lucky find' : 'Hidden badge'}</span>
  ${b.hint ? html`<span class="badge-desc">Hint: ${b.hint}</span>` : ''}
</li>`;
}

// A tab for each city with a stamp in this passport, plus the city being viewed (so you always
// see where you are), with its stamped count. No tabs for a one-city passport. Other cities are a
// switch away in the footer. Own passport: /<city>/passport; someone else's: ?city=.
function cityTabs(cities, theme, href) {
  const shown = (cities || []).filter(({ city, stamped }) => stamped > 0 || city.key === theme.key);
  if (shown.length < 2) return '';
  return html`<nav class="city-tabs" aria-label="Cities in this passport"><ul>
  ${shown.map(({ city, stamped, total }) => html`<li><a href="${href(city)}"${city.key === theme.key ? html` aria-current="page"` : ''}>
    <span class="city-tab-name">${city.copy.short}</span> <span class="city-tab-count">${stamped}<span class="visually-hidden"> of </span><span aria-hidden="true">/</span>${total}</span></a></li>`)}
</ul></nav>`;
}

export function passportPage({ teamBadges = [], user, csrf, parks, history, points, level, badges, readOnly = false, theme = { motifs: [], areas: [] }, next = null, week = null,
  cities = null, cityHref = (city) => cityPath(city, '/passport'), welcome = false, wantToGo = null, ad = null }) {
  // Saved parks are private: only the owner's own passport passes wantToGo (never /u/:handle).
  const showWantToGo = !readOnly && Array.isArray(wantToGo);
  const stamped = parks.filter((p) => p.first_visit);
  const total = parks.length;
  const mapData = parks.filter((p) => p.lat != null).map((p) => ({
    url: parkPath(p), name: p.name, lat: p.lat, lng: p.lng, stamped: Boolean(p.first_visit),
  }));
  // Visits in more than one city: say which city each history row is in.
  const manyCities = new Set(history.map((v) => v.city_key)).size > 1;
  const here = theme.key ? cityPath(theme, '/passport') : '/passport';
  // Numbered badges (Founding Member, limited editions) lead; the rest keep their order.
  const earned = badges.filter((b) => b.state === 'earned').sort((a, b) => Boolean(b.serial) - Boolean(a.serial));
  const levelPct = Math.round(level.progress * 100);

  // The newest stamps in this city, for the right-hand page of the cover.
  const latest = [...stamped].sort((a, b) => (a.first_visit < b.first_visit ? 1 : -1)).slice(0, 3)
    .map((p) => ({ ...p, visited_on: p.first_visit }));
  const pct = total ? Math.round((stamped.length / total) * 100) : 0;
  // Badges: earned first, then the three closest to earning; the rest wait behind "See all".
  const closest = badges.filter((b) => b.state === 'known' && b.target)
    .sort((a, b) => (b.progress / b.target - a.progress / a.target) || a.target - b.target).slice(0, 3);
  const shown = new Set([...earned, ...closest]);
  const rest = badges.filter((b) => !shown.has(b));
  const groups = collections(theme, parks);
  const anyStamped = stamped.length > 0;

  return {
    title: readOnly ? `${user.display_name}'s passport` : 'My passport',
    current: readOnly ? '' : 'passport',
    head: html`<link rel="stylesheet" href="/vendor/leaflet/leaflet.css">`,
    scripts: ['/js/passport-map.js', '/js/inspect.js', ...(welcome ? ['/js/welcome.js'] : []), ...(showWantToGo ? ['/js/want-to-go.js'] : []), ...(ad ? ['/js/ads.js'] : [])],
    body: html`
${welcome ? html`<span id="welcome-data" hidden data-name="${user.display_name}" data-city="${theme.copy?.short || ''}"></span>` : ''}
<header class="spread pp-cover">
  <div class="spread-page spread-left">
    <p class="eyebrow">Parks Passport${theme.key !== 'default' && theme.name ? ` · ${theme.name}` : ''}</p>
    <div class="cover-name">${avatar(user, { size: 56 })}<h1>${user.display_name}'s passport</h1></div>
    <p class="passport-count"><strong>${stamped.length} of ${total} parks stamped</strong></p>
    ${readOnly ? '' : html`<p class="passport-visibility">Visible to: ${VISIBILITY_LABELS[user.default_visibility]} · <a href="/account#visibility">Change</a></p>`}
    ${next ? html`<p class="cover-pills"><span class="pill pill-streak">${ICONS.flame}${streakText(next.streak).title}</span></p>` : ''}
    <div class="level">
      <p><span class="level-name">${level.name}</span> · <span class="points">${points} points</span></p>
      <span class="bar bar-level" role="progressbar" aria-label="Progress to ${level.next ? level.next.name : 'the top level'}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${levelPct}"><span style="width:${levelPct}%"></span></span>
      <p class="level-next">${level.next ? `${level.toNext} points to ${level.next.name}` : 'Top level reached!'}</p>
    </div>
  </div>
  <div class="spread-page spread-right">
    <div class="spread-ring"><div class="ring" style="--p:${pct}" aria-hidden="true"><span><strong>${pct}%</strong><small>explored</small></span></div></div>
    <p class="eyebrow">${anyStamped ? 'Latest stamps' : 'Your first stamp goes here'}</p>
    <ul class="spread-stamps pp-latest">
      ${latest.map((p, i) => spreadStamp(p, theme, i))}
      ${Array.from({ length: 3 - latest.length }, () => html`<li class="spread-stamp is-empty" aria-hidden="true"><span class="spread-seal"></span></li>`)}
    </ul>
  </div>
</header>

${cityTabs(cities, theme, cityHref)}
${next ? nextUpCards(next, { city: theme }) : ''}

<nav class="pp-jump" aria-label="Passport sections"><a href="#stamps-h">Stamps</a><a href="#badges">Badges <span class="pp-jump-count"><span class="visually-hidden">, </span>${earned.length}<span class="visually-hidden"> earned</span></span></a><a href="#map-h">Map</a><a href="#history-h">History</a></nav>

<section aria-labelledby="stamps-h" class="pp-stamps">
  <h2 id="stamps-h">Stamps</h2>
  <p class="muted">Every neighborhood is a page. Fill one to complete its ring.</p>
  ${groups.map((g, i) => collectionSection(g, theme, g.stamped > 0 || (!anyStamped && i === 0)))}
</section>

<section aria-labelledby="badges-h" id="badges" class="pp-badges">
  <h2 id="badges-h">Badges <span class="count">(${earned.length} earned)</span></h2>
  ${earned.length || closest.length ? html`<ul class="badge-grid">${[...earned, ...closest].map(badgeCard)}</ul>` : ''}
  ${rest.length ? html`<details class="more-badges"${earned.length || closest.length ? '' : html` open`}><summary>See all ${badges.length} badges</summary>
    <ul class="badge-grid">${rest.map(badgeCard)}</ul></details>` : ''}
</section>
${teamBadges.length ? html`<section aria-labelledby="team-h" id="team-badges" class="team-badges">
  <h2 id="team-h">Team badges <span class="count">(${teamBadges.length})</span></h2>
  <p class="muted">Earned together by reaching a group goal. They're yours to keep.</p>
  <ul class="badge-grid">${teamBadges.map((b) => html`<li class="badge earned">
    ${badgeArt(b.art)}
    <span class="badge-name">${b.name} <span class="tier"><span class="visually-hidden">level </span>${tierOf(b.times)}</span></span>
    <span class="badge-meta">${b.times > 1 ? `Earned ${b.times} times · ${b.group_name ? `last with ${b.group_name} · ` : ''}` : b.group_name ? `With ${b.group_name} · ` : ''}${formatDate(localDate(new Date(b.awarded_at)))}</span>
    ${b.description ? html`<span class="badge-desc">${b.description}</span>` : ''}
  </li>`)}</ul>
</section>` : ''}

<section aria-labelledby="map-h">
  <h2 id="map-h">Map</h2>
  <p class="map-legend"><span class="legend-stamped" aria-hidden="true">✓</span> Stamped
    <span class="legend-unstamped" aria-hidden="true">○</span> Not yet</p>
  <div id="passport-map" class="park-map passport-map" data-parks="${JSON.stringify(mapData)}"${theme.center ? html` data-center="${theme.center.lat},${theme.center.lng}"` : ''}></div>
</section>

${week && !readOnly ? weekCard({ week, goals: WEEKLY_GOALS }) : ''}

${showWantToGo ? html`<section aria-labelledby="want-h" id="want-to-go">
  <h2 id="want-h">Want to go</h2>
  <p class="muted">Parks you saved and haven't stamped yet. Only you can see this list.</p>
  ${wantToGo.length ? html`<ul class="want-list">${wantToGo.map((p) => html`<li>
    <span><a class="park-name" href="${parkPath(p)}">${p.name}</a>${p.address ? html`<br><span class="muted">${p.address}</span>` : ''}</span>
    ${saveButton({ park: p, saved: true, csrf, back: `${cityPath(theme, '/passport')}#want-to-go` })}
  </li>`)}</ul>` : html`<p>Nothing here yet. Tap the heart on a <a href="${cityPath(theme, '/parks')}">park</a> to save it for later.</p>`}
</section>` : ''}
${readOnly ? '' : html`<p class="sunshine-nudge"><a class="pill pill-sunshine" href="/sunshine?city=${theme.key}"><span aria-hidden="true">☀️</span> Drops of Sunshine</a></p>`}

<section aria-labelledby="history-h">
  <h2 id="history-h">Visit history</h2>
  ${history.length ? html`<ul class="history">
    ${history.map((v) => html`<li>
      <span><a class="park-name" href="${parkPath({ city_key: v.city_key, slug: v.park_slug })}">${v.park_name}</a><br>
        <span class="muted">${manyCities ? `${v.city_name} · ` : ''}${formatDate(v.visited_on)} · ${METHOD_LABELS[v.method]} · ${v.points} pts</span></span>
      ${readOnly ? '' : html`<form method="post" action="/visits/${v.id}/delete">
        ${csrfField(csrf)}<input type="hidden" name="back" value="${here}">
        <button type="submit" class="btn btn-quiet btn-small" aria-label="Delete visit to ${v.park_name} on ${formatDate(v.visited_on)}">Delete</button>
      </form>`}
    </li>`)}
  </ul>` : html`<p>${readOnly ? 'No visits yet.' : html`No visits yet. <a href="${theme.key ? cityPath(theme, '/parks') : '/parks'}">Find a park</a> and stamp it.`}</p>`}
</section>
${ad ? adCard(ad, `city-${theme.id}`) : ''}`,
  };
}
