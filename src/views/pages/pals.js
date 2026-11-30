import { parkPath } from '../urls.js';
import { html } from '../html.js';
import { badgeArt } from '../badge-art.js';
import { csrfField } from '../forms.js';
import { METHOD_LABELS } from '../../domain/visits.js';
import { formatDate, localDate } from '../../domain/time.js';
import { VISIBILITY_LABELS } from '../../domain/visibility.js';
import { avatar, sharesWithPals } from '../avatar.js';
import { REACTIONS, reactionRef } from '../../domain/reactions.js';

// The five reactions under a pal's stamp, badge or photo (SPEC Flow 26). Each is a small form, so it
// works without JS; public/js/reactions.js toggles it in place.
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
  const when = formatDate(localDate(new Date(item.at)));
  if (item.type === 'stamp') {
    return html`<li class="feed-item" id="${anchor}"><span class="feed-icon" aria-hidden="true">✓</span>
  <p>${who} stamped <a class="park-name" href="${parkPath({ city_key: item.city_key, slug: item.park_slug })}">${item.park_name}</a>
  <span class="muted">${formatDate(item.visited_on)} · ${METHOD_LABELS[item.method]}</span></p>${bar}</li>`;
  }
  if (item.type === 'photo') {
    return html`<li class="feed-item feed-photo" id="${anchor}"><a class="toned" href="/photos/${item.photo_id}/full"><img src="/photos/${item.photo_id}/thumb" alt="${item.caption || `Photo of ${item.park_name}`}" width="72" height="72" loading="lazy"></a>
  <p>${who} added a photo of <a class="park-name" href="${parkPath({ city_key: item.city_key, slug: item.park_slug })}">${item.park_name}</a> <span class="muted">${when}</span></p>${bar}</li>`;
  }
  return html`<li class="feed-item" id="${anchor}">${badgeArt(item.badge_art, 'feed-icon')}
  <p>${who} earned the <strong>${item.badge_name}</strong> badge <span class="muted">${when}</span></p>${bar}</li>`;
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

export function palsPage({ reactions = null, user, csrf, inviteUrl, pals, board, feed, page, notice, friendCode, requests = { incoming: [], outgoing: [] }, codeError = null, codeValue = '', groups = [] }) {
  return {
    title: 'Park Pals',
    current: 'pals',
    scripts: ['/js/copy.js', '/js/reactions.js'],
    body: html`
<h1>Park Pals</h1>
<p><a href="/groups">Groups</a>: explore as a team with your gym, club or class.</p>
${notice ? html`<p class="notice" role="status">${notice}</p>` : ''}
${user.default_visibility === 'private' ? html`<p class="notice">Your passport is private, so your pals can't see your stamps yet.
  <a href="/account#visibility">Change who can see it</a>.</p>` : ''}

${requestsSection({ requests, csrf })}

${makePalsSection({ csrf, inviteUrl, friendCode, codeError, codeValue })}

<section aria-labelledby="board-h">
  <h2 id="board-h">Leaderboard</h2>
  <ol class="leaderboard">
    ${board.map((r, i) => html`<li${r.id === user.id ? html` class="me"` : ''}>
      <span class="rank">${i + 1}</span>
      <span class="who">${avatar(r, { size: 32 })} ${r.id === user.id ? 'You' : html`<a href="/u/${r.handle}">${r.display_name}</a>`}</span>
      <span class="score">${r.parks} ${r.parks === 1 ? 'park' : 'parks'} · ${r.points} pts</span>
    </li>`)}
  </ol>
  ${pals.length === 0 ? html`<p>Invite a friend to see how you compare.</p>` : ''}
</section>

<section aria-labelledby="feed-h">
  <h2 id="feed-h">What your pals are up to</h2>
  ${feed.items.length ? html`<ul class="feed">${feed.items.map((i) => feedItem(i, { reactions, csrf, page }))}</ul>` : html`<p>Nothing yet. Pals' stamps and badges show up here when they share their passport with you.</p>`}
  <nav class="pager" aria-label="Feed pages">
    ${page > 1 ? html`<a href="/pals?page=${page - 1}">Newer</a>` : ''}
    ${feed.hasMore ? html`<a href="/pals?page=${page + 1}">Older</a>` : ''}
  </nav>
</section>

<section aria-labelledby="list-h">
  <h2 id="list-h">Your pals (${pals.length})</h2>
  ${pals.length ? html`<ul class="pal-list">
    ${pals.map((p) => html`<li>
      <span class="pal-who">${avatar(p, { size: 36, visible: p.visible })} ${p.visible ? html`<a href="/u/${p.handle}">${p.display_name}</a>` : p.display_name} <span class="muted">@${p.handle}</span></span>
      ${groups.length ? html`<form method="post" action="/groups/invite" class="inline-form pal-group-invite">
        ${csrfField(csrf)}<input type="hidden" name="user_id" value="${p.id}">
        <label class="visually-hidden" for="group-for-${p.id}">Group to invite ${p.display_name} to</label>
        <select id="group-for-${p.id}" name="group_id">${groups.map((g) => html`<option value="${g.id}">${g.emoji} ${g.name}</option>`)}</select>
        <button type="submit" class="btn btn-small">Invite to group<span class="visually-hidden">: ${p.display_name}</span></button>
      </form>` : ''}
      <form method="post" action="/pals/${p.handle}/remove">
        ${csrfField(csrf)}
        <button type="submit" class="btn btn-quiet btn-small" aria-label="Remove ${p.display_name} as a pal">Remove</button>
      </form>
    </li>`)}
  </ul>` : html`<p>No pals yet.</p>`}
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
    action = html`<form method="post" action="${here}/accept" class="card-form">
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
