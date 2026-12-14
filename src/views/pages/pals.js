import { parkPath } from '../urls.js';
import { html } from '../html.js';
import { badgeArt } from '../badge-art.js';
import { csrfField } from '../forms.js';
import { METHOD_LABELS } from '../../domain/visits.js';
import { formatDate, localDate } from '../../domain/time.js';
import { VISIBILITY_LABELS } from '../../domain/visibility.js';
import { avatar, sharesWithPals } from '../avatar.js';
import { REACTIONS, reactionRef } from '../../domain/reactions.js';

// The heart under a pal's stamp, badge or photo (SPEC Flow 26). It's a small form, so it works
// without JS; public/js/reactions.js toggles it in place.
function reactionBar(item, { reactions, csrf, page }) {
  const type = item.type === 'stamp' ? 'visit' : item.type;
  const { counts = {}, mine = new Set() } = reactions?.get(reactionRef(type, item.target_id, item.user_id)) || {};
  const what = item.type === 'stamp' ? 'stamp' : item.type === 'photo' ? 'photo' : 'badge';
  return html`<div class="reactions" role="group" aria-label="React to ${item.user.display_name}'s ${what}">
  ${Object.entries(REACTIONS).map(([key, r]) => html`<form method="post" action="/reactions" class="react-form">
    ${csrfField(csrf)}<input type="hidden" name="type" value="${type}"><input type="hidden" name="id" value="${item.target_id}">
    <input type="hidden" name="owner" value="${item.user_id}"><input type="hidden" name="reaction" value="${key}"><input type="hidden" name="page" value="${page}">
    <button type="submit" class="react${mine.has(key) ? ' is-on' : ''}" aria-pressed="${mine.has(key) ? 'true' : 'false'}" title="${r.label}" data-reaction="${key}">
      <span aria-hidden="true">${r.emoji}</span><span class="visually-hidden">${r.label}</span><span class="react-count">${counts[key] || ''}</span></button>
  </form>`)}
</div>`;
}

function feedItem(item, ctx) {
  const who = html`${avatar(item.user, { size: 28, visible: sharesWithPals(item.user) })} <a href="/u/${item.user.handle}">${item.user.display_name}</a>`;
  const anchor = `r-${item.type === 'stamp' ? 'visit' : item.type}-${item.target_id}-${item.user_id}`;
  const bar = ctx ? reactionBar(item, ctx) : '';
  if (item.type === 'stamp') {
    // The day heading shows when it was stamped; a stamp logged for another day says which.
    const visited = item.visited_on !== item.day ? html` · visited ${formatDate(item.visited_on)}` : '';
    return html`<li class="feed-item" id="${anchor}"><span class="feed-icon" aria-hidden="true">✓</span>
  <p>${who} stamped <a class="park-name" href="${parkPath({ city_key: item.city_key, slug: item.park_slug })}">${item.park_name}</a>
  <span class="muted">${METHOD_LABELS[item.method]}${visited}</span></p>${bar}</li>`;
  }
  if (item.type === 'photo') {
    return html`<li class="feed-item feed-photo" id="${anchor}"><a class="toned" href="/photos/${item.photo_id}/full" data-turbo="false"><img src="/photos/${item.photo_id}/thumb" alt="${item.caption || `Photo of ${item.park_name}`}" width="72" height="72" loading="lazy"></a>
  <p>${who} added a photo of <a class="park-name" href="${parkPath({ city_key: item.city_key, slug: item.park_slug })}">${item.park_name}</a></p>${bar}</li>`;
  }
  return html`<li class="feed-item" id="${anchor}">${badgeArt(item.badge_art, 'feed-icon')}
  <p>${who} earned the <strong>${item.badge_name}</strong> badge</p>${bar}</li>`;
}

// The feed under one heading per day ("November 29, 2026"), newest first.
function feedByDay(items, ctx) {
  const days = [];
  for (const item of items) {
    const day = localDate(new Date(item.at));
    if (days.at(-1)?.day !== day) days.push({ day, items: [] });
    days.at(-1).items.push({ ...item, day });
  }
  return days.map((d) => html`<h3 class="feed-day">${formatDate(d.day)}</h3>
  <ul class="feed">${d.items.map((i) => feedItem(i, ctx))}</ul>`);
}

function requestsSection({ requests, csrf }) {
  const { incoming, outgoing } = requests;
  if (!incoming.length && !outgoing.length) return '';
  const button = (r, action, label, cls) => html`<form method="post" action="/pals/requests/${r.id}/${action}">
      ${csrfField(csrf)}<button type="submit" class="btn btn-small ${cls}">${label}<span class="visually-hidden"> ${r.display_name}</span></button></form>`;
  return html`<section aria-labelledby="req-h" id="requests">
  <h2 id="req-h">Pal requests</h2>
  ${incoming.length ? html`<ul class="pal-list">${incoming.map((r) => html`<li>
    <span class="pal-who">${avatar({ id: r.user_id, display_name: r.display_name, avatar_key: r.avatar_key }, { size: 36, visible: r.face })} <span><strong>${r.display_name}</strong> <span class="muted">@${r.handle}</span> wants to be Park Pals</span></span>
    <span class="request-actions">${button(r, 'accept', 'Accept', 'btn-primary')}${button(r, 'decline', 'Decline', 'btn-quiet')}</span>
  </li>`)}</ul>` : ''}
  ${outgoing.length ? html`<h3>Waiting for an answer</h3><ul class="pal-list">${outgoing.map((r) => html`<li>
    <span class="pal-who">${avatar({ id: r.user_id, display_name: r.display_name, avatar_key: r.avatar_key }, { size: 36, visible: r.face })} ${r.display_name} <span class="muted">@${r.handle}</span></span>
    ${button(r, 'cancel', 'Cancel request', 'btn-quiet')}
  </li>`)}</ul>` : ''}
</section>`;
}

// "Make new pals": the invite link up front (the easy way), with friend codes folded away below
// so the box stays short and the pals' activity is close by. Opens on a code error or at /pals#add.
function makePalsSection({ csrf, inviteUrl, friendCode, codeError, codeValue }) {
  return html`<section aria-labelledby="make-h" class="card-form make-pals">
  <h2 id="make-h">Make new pals</h2>
  <p>Send your invite link to a friend. When they open it and accept, you're Park Pals.</p>
  <div class="copy-row">
    <label for="invite-link" class="visually-hidden">Your invite link</label>
    <input id="invite-link" type="text" readonly value="${inviteUrl}">
    <button type="button" class="btn btn-primary" data-share="#invite-link" hidden>Share link</button>
    <button type="button" class="btn" data-copy="#invite-link" hidden>Copy link</button>
  </div>
  <details class="more-ways" id="add"${codeError ? html` open` : ''}>
    <summary>Friend codes</summary>
    <p class="hint">Share your code, or type a friend's. A code sends a request; you're Park Pals once they accept.</p>
    <div class="copy-row">
      <label for="my-code">Your friend code</label>
      <input id="my-code" type="text" readonly value="${friendCode}" class="friend-code">
      <button type="button" class="btn" data-copy="#my-code" hidden>Copy code</button>
    </div>
    <form method="post" action="/pals/code" class="add-code" novalidate>
      ${csrfField(csrf)}
      <div class="field${codeError ? ' field-error' : ''}">
        <label for="code">Add a pal by code</label>
        ${codeError ? html`<p class="error-text" id="code-error" role="alert" tabindex="-1" data-announce>${codeError}</p>` : ''}
        <input id="code" name="code" type="text" class="friend-code" value="${codeValue ?? ''}" placeholder="ABCD-EFGH" maxlength="20"
          autocomplete="off" autocapitalize="characters" spellcheck="false"${codeError ? html` aria-invalid="true" aria-describedby="code-error"` : ''}>
      </div>
      <button type="submit" class="btn btn-primary">Send request</button>
    </form>
    <details class="link-reset">
      <summary>Invite link shared with the wrong people?</summary>
      <p>Anyone who opens your link can become your pal. Make a new one and the old link stops working. Your pals stay your pals.</p>
      <form method="post" action="/pals/invite/regenerate" class="inline-form">
        ${csrfField(csrf)}
        <button type="submit" class="btn btn-quiet">Make a new link</button>
      </form>
    </details>
  </details>
</section>`;
}

/**
 * One pal's menu: their passport (if I can see it), invite them to one of my groups, remove them.
 * A plain <details>, so it works without JS; the panel floats under the "⋯" button.
 */
function palMenu(p, { csrf, groups }) {
  return html`<details class="pal-menu">
    <summary class="btn btn-quiet btn-small" aria-label="Options for ${p.display_name}"><span aria-hidden="true">⋯</span></summary>
    <div class="pal-menu-panel">
      ${p.visible ? html`<a class="pal-menu-item" href="/u/${p.handle}">See ${p.display_name}’s passport</a>` : html`<p class="hint">Their passport is private.</p>`}
      ${groups.length ? html`<form method="post" action="/groups/invite" class="pal-group-invite">
        ${csrfField(csrf)}<input type="hidden" name="user_id" value="${p.id}">
        <label for="group-for-${p.id}">Invite to a group</label>
        <span class="pal-group-row"><select id="group-for-${p.id}" name="group_id">${groups.map((g) => html`<option value="${g.id}">${g.emoji} ${g.name}</option>`)}</select>
        <button type="submit" class="btn btn-small">Invite to group<span class="visually-hidden">: ${p.display_name}</span></button></span>
      </form>` : html`<a class="pal-menu-item" href="/groups">Start or join a group</a>`}
      <form method="post" action="/pals/${p.handle}/remove">
        ${csrfField(csrf)}
        <button type="submit" class="btn btn-quiet btn-small pal-remove">Remove as a pal<span class="visually-hidden">: ${p.display_name}</span></button>
      </form>
    </div>
  </details>`;
}

/**
 * "Your pals": me and my pals ranked by parks stamped, then points (the leaderboard), with each pal's
 * menu. Pals whose passport is private to me aren't ranked: they're listed after, without counts.
 */
function palBoard({ user, board, pals, csrf, groups }) {
  const byId = new Map(pals.map((p) => [p.id, p]));
  const ranked = board.map((r) => ({ ...r, ...(byId.get(r.id) || {}), parks: r.parks, points: r.points }));
  const rankedIds = new Set(board.map((r) => r.id));
  const unranked = pals.filter((p) => !rankedIds.has(p.id));
  const row = (p, rank) => {
    const me = p.id === user.id;
    return html`<li class="${me ? 'me' : ''}${rank ? '' : ' unranked'}">
      <span class="rank">${rank ? rank : html`<span aria-hidden="true">–</span><span class="visually-hidden">Not ranked</span>`}</span>
      <span class="who">${avatar(p, { size: 40, visible: me || p.visible })}
        <span class="who-text">${me ? html`<strong>You</strong>` : p.visible ? html`<a href="/u/${p.handle}">${p.display_name}</a>` : html`<strong>${p.display_name}</strong>`}
          <span class="score">${rank ? `${p.parks} ${p.parks === 1 ? 'park' : 'parks'} · ${p.points} pts` : 'Passport private'}${me ? '' : html` · @${p.handle}`}</span></span></span>
      ${me ? '' : palMenu(p, { csrf, groups })}
    </li>`;
  };
  return html`<section aria-labelledby="list-h">
  <h2 id="list-h">Your pals (${pals.length})</h2>
  <p class="hint">Ranked by parks stamped, then points.${unranked.length ? ' Pals with a private passport are listed last, without counts.' : ''}</p>
  <ol class="leaderboard pal-board" aria-labelledby="list-h">
    ${ranked.map((p, i) => row(p, i + 1))}
    ${unranked.map((p) => row(p, 0))}
  </ol>
  ${pals.length === 0 ? html`<p>No pals yet. Send a friend your invite link below to see how you compare.</p>` : ''}
</section>`;
}

export function palsPage({ reactions = null, user, csrf, inviteUrl, pals, board, feed, page, notice, friendCode, requests = { incoming: [], outgoing: [] }, codeError = null, codeValue = '', groups = [] }) {
  return {
    title: 'Park Pals',
    current: 'pals',
    scripts: ['/js/copy.js', '/js/reactions.js', '/js/pal-menu.js'],
    body: html`
<h1>Park Pals</h1>
<p><a href="/groups">Groups</a>: explore as a team with your gym, club or class.</p>
${notice ? html`<p class="notice" role="status">${notice}</p>` : ''}
${user.default_visibility === 'private' ? html`<p class="notice">Your passport is private, so your pals can't see your stamps yet.
  <a href="/account#visibility">Change who can see it</a>.</p>` : ''}

${requestsSection({ requests, csrf })}

${palBoard({ user, board, pals, csrf, groups })}

${makePalsSection({ csrf, inviteUrl, friendCode, codeError, codeValue })}

<section aria-labelledby="feed-h">
  <h2 id="feed-h">What your pals are up to</h2>
  ${feed.items.length ? feedByDay(feed.items, { reactions, csrf, page }) : html`<p>Nothing yet. Pals' stamps and badges show up here when they share their passport with you.</p>`}
  <nav class="pager" aria-label="Feed pages">
    ${page > 1 ? html`<a href="/pals?page=${page - 1}">Newer</a>` : ''}
    ${feed.hasMore ? html`<a href="/pals?page=${page + 1}">Older</a>` : ''}
  </nav>
</section>`,
  };
}

export function invitePage({ inviter, user, csrf, token, state, city = null, invitedFrom = null }) {
  const here = `/pals/invite/${token}`;
  let action;
  if (!user) {
    action = html`<p>Create your passport and you're Park Pals with ${inviter.display_name} right away. Already have one? Log in to accept.</p>
      <p><a class="btn btn-primary" href="/signup?next=${encodeURIComponent(here)}">Create your passport</a>
      <a class="btn" href="/login?next=${encodeURIComponent(here)}">Log in</a></p>`;
  } else if (state === 'self') {
    action = html`<p>This is your own invite link. Send it to a friend.</p><p><a href="/pals">Back to Park Pals</a></p>`;
  } else if (state === 'already') {
    action = html`<p>You're already Park Pals.</p><p><a href="/pals">See your pals</a></p>`;
  } else {
    // Not a Turbo form: on a problem the route answers with this page, not a redirect (see auth.js).
    action = html`<form method="post" action="${here}/accept" data-turbo="false" class="card-form">
      ${csrfField(csrf)}
      <p>You'll see each other's stamps and badges whenever you each share your passport with Park Pals.</p>
      <button type="submit" class="btn btn-primary">Accept and become Park Pals</button>
    </form>`;
  }
  return {
    title: `${inviter.display_name} invited you`,
    body: html`<div class="narrow">
<div class="cover-name">${avatar(inviter, { size: 56, visible: inviter.face })}<h1>${inviter.display_name} invited you to be Park Pals</h1></div>
${invitedFrom ? html`<p class="muted">${inviter.display_name} explores ${invitedFrom.copy.short}. You're near ${city.copy.short}, so your passport starts there. Park Pals count in every city.</p>` : ''}
${action}
</div>`,
  };
}

// An invite link that doesn't match anyone's current link (regenerated, renewed after removing a
// pal, or cut short when pasted). Says nothing about whose it was.
export function deadInvitePage({ user }) {
  return {
    title: 'Invite link not working',
    body: html`<div class="narrow">
<h1>This invite link doesn't work anymore</h1>
<p>Your friend may have made a new link, or part of the link got cut off when it was pasted.</p>
<p>Ask them to copy their link again from their Park Pals page, or to send you their <strong>friend code</strong>.</p>
${user ? html`<p><a class="btn btn-primary" href="/pals#add">Add a pal by code</a></p>`
    : html`<p><a class="btn btn-primary" href="/signup?next=/pals">Create your passport</a> <a class="btn" href="/login?next=/pals">Log in</a></p>`}
</div>`,
  };
}

export function visibilityForm({ csrf, user }) {
  return html`<section id="visibility" aria-labelledby="vis-h">
<h2 id="vis-h">Who can see my passport</h2>
<p>This covers your stamps and badges, and is the starting setting for new photos and reviews.</p>
<form method="post" action="/account/visibility" class="card-form">
  ${csrfField(csrf)}
  <fieldset class="radio-group">
    <legend class="visually-hidden">Passport visibility</legend>
    ${['private', 'pals', 'public'].map((v) => html`<label class="check"><input type="radio" name="default_visibility" value="${v}"${user.default_visibility === v ? html` checked` : ''}> ${VISIBILITY_LABELS[v]}</label>`)}
  </fieldset>
  ${user.default_visibility === 'public' ? html`<p class="hint">Your public passport: <a href="/u/${user.handle}">/u/${user.handle}</a></p>` : ''}
  <button type="submit" class="btn btn-primary">Save</button>
</form>
</section>`;
}

// Nudge shown after a stamp or badge while the passport is private (until dismissed 3 times).
export function shareNudge({ csrf, back }) {
  return html`<div class="nudge">
  <p><strong>Share your passport with Park Pals?</strong> Right now only you can see your stamps.</p>
  <div class="actions">
    <form method="post" action="/account/visibility">${csrfField(csrf)}
      <input type="hidden" name="default_visibility" value="pals"><input type="hidden" name="back" value="${back}"><input type="hidden" name="source" value="nudge">
      <button type="submit" class="btn btn-primary btn-small">Share with Park Pals</button></form>
    <form method="post" action="/account/nudge/dismiss">${csrfField(csrf)}
      <input type="hidden" name="back" value="${back}">
      <button type="submit" class="btn btn-quiet btn-small">Not now</button></form>
  </div>
</div>`;
}
