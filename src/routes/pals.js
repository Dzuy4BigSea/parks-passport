import { requireUser, safeNext } from '../lib/auth.js';
import { reactionsFor, toggleReaction } from '../domain/reactions.js';
import { myGroups } from '../domain/groups.js';
import {
  inviteTokenFor, regenerateInvite, inviterForToken, acceptInvite, removePal, palsOf, leaderboard, palsFeed,
  friendCodeFor, formatCode, requestByCode, palRequests, answerRequest, cancelRequest, CODE_LIMITS,
} from '../domain/pals.js';
import { areFriends, canViewOwner, withFaces, VISIBILITY } from '../domain/visibility.js';
import { badgeBoard } from '../domain/badges/index.js';
import { totalPoints } from '../domain/points.js';
import { levelFor } from '../domain/levels.js';
import { palsPage, invitePage, deadInvitePage } from '../views/pages/pals.js';
import { passportPage } from '../views/pages/passport.js';
import { passportData, cityProgress } from '../domain/passport.js';
import { listCities, cityByKey, cityById, nearbyOtherCity } from '../domain/city.js';

const requestsWithFaces = (db, userId) => {
  const { incoming, outgoing } = palRequests(db, userId);
  return { incoming: withFaces(db, userId, incoming, 'user_id'), outgoing: withFaces(db, userId, outgoing, 'user_id') };
};

export default async function palRoutes(app) {
  const { db } = app;
  const now = () => app.now();

  const NOTICES = {
    accepted: "You're now Park Pals!",
    regenerated: 'New invite link made. The old one no longer works.',
    removed: 'Pal removed. Your invite link was renewed, so the old one no longer works.',
    requested: "Request sent. You'll be Park Pals when they accept.",
    declined: "Request declined. They won't be able to send you another.",
    cancelled: 'Request cancelled.',
    group_invited: 'Group invite sent. They\u2019ll see it in their notifications.',
    group_already: 'They\u2019re already in that group, or already invited.',
  };
  const showPals = (req, reply, extra = {}) => {
    const user = req.user;
    const page = Math.max(1, Math.min(1000, Number.parseInt(req.query?.page, 10) || 1));
    const feed = palsFeed(db, user.id, { page });
    // Reactions on each feed item (SPEC Flow 26): counts, and which ones are mine.
    const reactions = reactionsFor(db, user.id, feed.items.map((i) => ({ type: i.type === 'stamp' ? 'visit' : i.type, id: i.target_id, ownerId: i.user_id })));
    return reply.page(palsPage({
      reactions,
      user, csrf: req.csrfToken(), page, notice: NOTICES[req.query?.done],
      // The link opens in the inviter's home city (?city=), so a Westminster friend lands in Westminster.
      // Not the city they happen to be browsing: on a trip to Lakeland, a St. Pete friend's link would
      // otherwise make Lakeland their city (and their home city when they sign up from it).
      inviteUrl: `${app.config.baseUrl}/pals/invite/${inviteTokenFor(db, user.id, { now: now(), onCreate: () => app.track(user.id, 'pal_invite_created') })}?city=${(user.home_city_id && cityById(db, user.home_city_id)?.key) || req.city.key}`,
      friendCode: formatCode(friendCodeFor(db, user.id, { now: now() })), requests: requestsWithFaces(db, user.id),
      pals: palsOf(db, user.id).map((p) => ({ ...p, visible: canViewOwner(db, user.id, p.id, p.default_visibility) })), board: leaderboard(db, user.id), feed,
      groups: myGroups(db, user.id),
      ...extra,
    }));
  };

  app.get('/pals', { preHandler: requireUser }, async (req, reply) => showPals(req, reply));

  // Toggle a reaction on a pal's stamp, badge or photo (SPEC Flow 26). JSON for public/js/reactions.js,
  // otherwise back to the feed item. 404 for anything this member can't see in their feed.
  app.post('/reactions', { preHandler: requireUser }, async (req, reply) => {
    const num = (v) => (/^\d+$/.test(String(v ?? '')) ? Number(v) : null);
    const result = toggleReaction(db, req.user.id, {
      type: String(req.body.type), id: num(req.body.id), reaction: String(req.body.reaction), owner: num(req.body.owner),
    }, { now: now() });
    if (!result) return reply.callNotFound();
    if (String(req.headers.accept || '').includes('application/json')) {
      return reply.header('Cache-Control', 'no-store').send({ on: result.on, counts: result.counts, mine: [...result.mine] });
    }
    const page = num(req.body.page);
    return reply.redirect(`/pals${page > 1 ? `?page=${page}` : ''}#r-${String(req.body.type)}-${num(req.body.id)}-${result.ownerId}`, 303);
  });

  // Friend codes: typing a code sends a request; the code's owner accepts or declines it.
  const CODE_ERRORS = {
    format: () => 'Type the 8-character code your friend shared, like ABCD-EFGH.',
    invalid: () => "That code doesn't match anyone. Check it and try again.",
    limited: () => 'Too many codes that didn\'t match. Try again in an hour.',
    self: () => "That's your own code. Share it with a friend.",
    already: (to) => `You're already Park Pals with ${to.display_name}.`,
    pending: (to) => `You already asked ${to.display_name}. They'll see it on their Pals page.`,
    daily: () => `That's ${CODE_LIMITS.requestsPerDay} requests today. Try again tomorrow.`,
  };
  app.post('/pals/code', { preHandler: requireUser }, async (req, reply) => {
    const result = requestByCode(db, req.user, req.body.code, { now: now(), random: app.random });
    if (result.error) {
      return showPals(req, reply.code(result.error === 'limited' || result.error === 'daily' ? 429 : 422), {
        codeError: CODE_ERRORS[result.error](result.to), codeValue: String(req.body.code ?? '').slice(0, 20),
      });
    }
    if (result.paired) app.track(req.user.id, 'pal_accepted');
    return reply.redirect(`/pals?done=${result.paired ? 'accepted' : 'requested'}`, 303);
  });
  const requestId = (req) => (/^\d+$/.test(req.params.id) ? Number(req.params.id) : 0);
  for (const action of ['accept', 'decline']) {
    app.post(`/pals/requests/:id/${action}`, { preHandler: requireUser }, async (req, reply) => {
      const result = answerRequest(db, req.user.id, requestId(req), action === 'accept', { now: now(), random: app.random });
      if (!result) return reply.callNotFound();
      if (action === 'accept') app.track(req.user.id, 'pal_accepted');
      const done = action === 'accept' ? 'accepted' : 'declined';
      // Answered from the notification center: back there (SPEC Flow 8).
      return reply.redirect(req.body.from === 'notifications' ? `/notifications?done=${done}` : `/pals?done=${done}`, 303);
    });
  }
  app.post('/pals/requests/:id/cancel', { preHandler: requireUser }, async (req, reply) => {
    if (!cancelRequest(db, req.user.id, requestId(req))) return reply.callNotFound();
    return reply.redirect('/pals?done=cancelled', 303);
  });

  app.post('/pals/invite/regenerate', { preHandler: requireUser }, async (req, reply) => {
    regenerateInvite(db, req.user.id, { now: now() });
    app.track(req.user.id, 'pal_invite_created');
    return reply.redirect('/pals?done=regenerated', 303);
  });

  const inviteState = (inviter, user) => {
    if (!user) return 'signed-out';
    if (inviter.id === user.id) return 'self';
    return areFriends(db, inviter.id, user.id) ? 'already' : 'open';
  };

  // A link that no longer works says so (still a 404) and points to what to do instead.
  const deadLink = (req, reply) => reply.code(404).page(deadInvitePage({ user: req.user }));

  app.get('/pals/invite/:token', async (req, reply) => {
    const inviter = inviterForToken(db, req.params.token);
    if (!inviter) return deadLink(req, reply);
    // The link carries the inviter's city (?city=, for the share preview). A new visitor whose IP
    // clearly puts them near another city gets that city instead: this page, and their home city
    // when they sign up (it's remembered). Members keep their own city.
    let invitedFrom = null;
    if (req.user && req.cityAsked) { // a member keeps the city they had (the link only sets a newcomer's)
      const keep = req.cityBefore() || (req.user.home_city_id && cityById(db, req.user.home_city_id)) || req.city;
      req.city = keep;
      reply.rememberCity(keep);
    }
    const near = !req.user && req.cityAsked && app.geoip ? nearbyOtherCity(db, app.geoip.lookup(req.ip), req.city) : null;
    if (near) {
      invitedFrom = req.city;
      req.city = near;
      reply.rememberCity(near);
    }
    return reply.page({ city: req.city, ...invitePage({
      inviter: withFaces(db, req.user?.id ?? null, [inviter])[0], user: req.user, csrf: req.csrfToken(), token: req.params.token, state: inviteState(inviter, req.user),
      city: req.city, invitedFrom,
    }) });
  });

  app.post('/pals/invite/:token/accept', { preHandler: requireUser }, async (req, reply) => {
    const inviter = inviterForToken(db, req.params.token);
    if (!inviter) return deadLink(req, reply);
    const result = acceptInvite(db, inviter, req.user, { now: now(), random: app.random });
    if (result.ok) app.track(req.user.id, 'pal_accepted');
    if (result.error) {
      return reply.page(invitePage({ inviter, user: req.user, csrf: req.csrfToken(), token: req.params.token, state: result.error }));
    }
    return reply.redirect('/pals?done=accepted', 303);
  });

  app.post('/pals/:handle/remove', { preHandler: requireUser }, async (req, reply) => {
    const pal = db.prepare('SELECT id FROM users WHERE handle = ?').get(String(req.params.handle));
    if (!pal || !removePal(db, req.user.id, pal.id, { now: now() })) return reply.callNotFound();
    return reply.redirect('/pals?done=removed', 303);
  });

  app.post('/account/visibility', { preHandler: requireUser }, async (req, reply) => {
    const v = req.body.default_visibility;
    if (!VISIBILITY.includes(v)) return reply.code(422).type('text/plain').send('Choose who can see your passport.');
    db.prepare('UPDATE users SET default_visibility = ? WHERE id = ?').run(v, req.user.id);
    if (req.body.source === 'nudge') app.track(req.user.id, 'share_prompt_action', { action: 'share' });
    const back = typeof req.body.back === 'string' && req.body.back ? safeNext(req.body.back) : '/account?done=visibility';
    return reply.redirect(back, 303);
  });

  app.post('/account/nudge/dismiss', { preHandler: requireUser }, async (req, reply) => {
    db.prepare('UPDATE users SET share_nudge_dismissals = share_nudge_dismissals + 1 WHERE id = ?').run(req.user.id);
    app.track(req.user.id, 'share_prompt_action', { action: 'dismiss' });
    return reply.redirect(safeNext(req.body.back), 303);
  });

  // Someone's passport, if its visibility lets this viewer see it; otherwise 404 (never 403),
  // so it doesn't reveal whether the account exists.
  app.get('/u/:handle', async (req, reply) => {
    const owner = db.prepare('SELECT * FROM users WHERE handle = ?').get(String(req.params.handle));
    if (!owner || !canViewOwner(db, req.user?.id ?? null, owner.id, owner.default_visibility)) return reply.callNotFound();
    if (req.user?.id === owner.id && req.query.preview !== '1') return reply.redirect('/passport');
    const points = totalPoints(db, owner.id);
    // One city's stamps at a time: ?city=, else the city they've stamped most, else the viewer's.
    const cities = cityProgress(db, owner.id, listCities(db));
    const most = [...cities].sort((a, b) => b.stamped - a.stamped)[0];
    const city = cityByKey(db, String(req.query.city || '')) || (most?.stamped ? most.city : req.city);
    const handle = encodeURIComponent(owner.handle);
    return reply.page(passportPage({
      ...passportData(db, owner.id, { cityId: city.id }), user: owner, csrf: req.csrfToken(), points, level: levelFor(points),
      badges: badgeBoard(db, owner.id).filter((b) => b.state === 'earned'), readOnly: true, theme: city,
      cities, cityHref: (c) => `/u/${handle}?city=${c.key}${req.query.preview === '1' ? '&preview=1' : ''}`,
    }));
  });
}
