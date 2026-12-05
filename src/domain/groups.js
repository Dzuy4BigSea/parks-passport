// Groups (SPEC Flow 23): a gym, a running club, a class. Members see each other's display names and
// counts (parks stamped, check-ins, badges, level), never locations, photos, reviews or visits.
// Creating a group is unlocked by 10 GPS check-ins (the Troop Leader badge) or by an admin.
import crypto from 'node:crypto';
import { notify } from './notifications.js';
import { normalizeCode } from './pals.js';
import { areFriends } from './visibility.js';
import { totalPoints } from '../gamification/points.js';
import { levelFor } from './levels.js';

export const TROOP_LEADER_GPS = 10; // check-ins by GPS that unlock creating groups
export const TROOP_LEADER_SLUG = 'troop-leader';
export const CREATE_EARNED = 3; // groups a Troop Leader can start
export const JOIN_BASE = 5; // groups anyone can be in
export const JOIN_UNLOCK_GPS = 25; // ...and after this many GPS check-ins
export const JOIN_UNLOCKED = 10;
export const NAME_MAX = 40;
export const DESCRIPTION_MAX = 200;

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // as friend codes: no 0/O, 1/I/L
const newCode = () => Array.from({ length: 8 }, () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]).join('');
const iso = (now) => now.toISOString();
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/**
 * The "You can start groups" email goes once per member, ever: true the first time this is asked
 * (and records it), false after. Migration 040 counted existing Troop Leaders as sent.
 */
export const claimGroupsWelcome = (db, userId, { now = new Date() } = {}) => db.prepare(
  'UPDATE users SET groups_welcome_at = ? WHERE id = ? AND groups_welcome_at IS NULL').run(now.toISOString(), userId).changes === 1;

export const gpsCheckins = (db, userId) => db.prepare("SELECT COUNT(*) FROM visits WHERE user_id = ? AND method = 'gps'").pluck().get(userId);

/** What this member may do: { gps, canCreate, createLimit, owned, joinLimit, joined }. */
export function groupAllowance(db, user) {
  const row = db.prepare('SELECT group_create_limit, group_join_limit FROM users WHERE id = ?').get(user.id) || {};
  const gps = gpsCheckins(db, user.id);
  const createLimit = row.group_create_limit ?? (gps >= TROOP_LEADER_GPS ? CREATE_EARNED : 0);
  const joinLimit = row.group_join_limit ?? (gps >= JOIN_UNLOCK_GPS ? JOIN_UNLOCKED : JOIN_BASE);
  const owned = db.prepare('SELECT COUNT(*) FROM member_groups WHERE owner_id = ?').pluck().get(user.id);
  const joined = db.prepare('SELECT COUNT(*) FROM group_members WHERE user_id = ?').pluck().get(user.id);
  return { gps, createLimit, owned, canCreate: owned < createLimit && joined < joinLimit, joinLimit, joined };
}

/** The member's groups, for the groups page and the home card. */
export const myGroups = (db, userId) => db.prepare(`SELECT g.*, (g.owner_id = ?) AS is_owner, (g.owner_id = gm.user_id OR gm.role = 'admin') AS can_manage,
    (SELECT COUNT(*) FROM group_members m WHERE m.group_id = g.id) AS members,
    (SELECT COUNT(*) FROM group_requests r WHERE r.group_id = g.id) AS requests
  FROM group_members gm JOIN member_groups g ON g.id = gm.group_id WHERE gm.user_id = ? ORDER BY g.name COLLATE NOCASE`).all(userId, userId);

/** A group this member is in (else null: the page is a 404 for anyone else). */
export const groupForMember = (db, groupId, userId) => db.prepare(`SELECT g.*, (g.owner_id = ?) AS is_owner,
    (g.owner_id = gm.user_id OR gm.role = 'admin') AS can_manage FROM member_groups g
  JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = ? WHERE g.id = ?`).get(userId, userId, groupId) || null;

/** The owner and co-admins: they answer requests and hear about joins. */
export const managersOf = (db, groupId) => db.prepare(`SELECT gm.user_id FROM group_members gm JOIN member_groups g ON g.id = gm.group_id
  WHERE gm.group_id = ? AND (gm.user_id = g.owner_id OR gm.role = 'admin') ORDER BY gm.user_id`).pluck().all(groupId);
const notifyManagers = (db, groupId, note, opts, skip = null) => {
  for (const id of managersOf(db, groupId)) if (id !== skip) notify(db, id, note, opts);
};

export const isMember = (db, groupId, userId) => Boolean(db.prepare('SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?').get(groupId, userId));

export const groupByCode = (db, input) => {
  const code = normalizeCode(input);
  return code ? db.prepare(`SELECT g.*, (SELECT COUNT(*) FROM group_members m WHERE m.group_id = g.id) AS members
    FROM member_groups g WHERE g.code = ?`).get(code) || null : null;
};

function validate({ name, emoji, description }) {
  const errors = {};
  const n = clean(name);
  if (!n) errors.name = 'Give your group a name.';
  else if (n.length > NAME_MAX) errors.name = `Use ${NAME_MAX} characters or fewer.`;
  const e = clean(emoji) || '🌳';
  const graphemes = [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(e)];
  if (graphemes.length !== 1 || !/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(e)) errors.emoji = 'Use one emoji.';
  const d = clean(description);
  if (d.length > DESCRIPTION_MAX) errors.description = `Use ${DESCRIPTION_MAX} characters or fewer.`;
  return { errors, values: { name: n, emoji: e, description: d } };
}

function uniqueCode(db) {
  for (let i = 0; i < 20; i += 1) {
    const code = newCode();
    if (!db.prepare('SELECT 1 FROM member_groups WHERE code = ?').get(code)) return code;
  }
  throw new Error('could not make a group code');
}

/** Starts a group with this member as owner. Returns { group } or { errors } or { error: 'locked' }. */
export function createGroup(db, user, form, { now = new Date() } = {}) {
  const allowance = groupAllowance(db, user);
  if (!allowance.canCreate) return { error: 'locked' };
  const { errors, values } = validate(form);
  if (Object.keys(errors).length) return { errors, values };
  return db.transaction(() => {
    const id = db.prepare(`INSERT INTO member_groups (name, emoji, description, owner_id, code, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(values.name, values.emoji, values.description, user.id, uniqueCode(db), iso(now)).lastInsertRowid;
    db.prepare('INSERT INTO group_members (group_id, user_id, joined_at) VALUES (?, ?, ?)').run(id, user.id, iso(now));
    return { group: db.prepare('SELECT * FROM member_groups WHERE id = ?').get(id) };
  })();
}

/** Owner: name, emoji, description, and what the code does. */
export function updateGroup(db, group, form) {
  const { errors, values } = validate(form);
  if (Object.keys(errors).length) return { errors, values };
  const mode = form.join_mode === 'open' ? 'open' : 'ask';
  db.prepare('UPDATE member_groups SET name = ?, emoji = ?, description = ?, join_mode = ? WHERE id = ?')
    .run(values.name, values.emoji, values.description, mode, group.id);
  return { ok: true };
}

export const regenerateGroupCode = (db, groupId) => db.prepare('UPDATE member_groups SET code = ? WHERE id = ?').run(uniqueCode(db), groupId);

function addMember(db, groupId, userId, now) {
  db.prepare('INSERT OR IGNORE INTO group_members (group_id, user_id, joined_at) VALUES (?, ?, ?)').run(groupId, userId, iso(now));
  db.prepare('DELETE FROM group_requests WHERE group_id = ? AND user_id = ?').run(groupId, userId);
  db.prepare('DELETE FROM group_invites WHERE group_id = ? AND to_user = ?').run(groupId, userId);
}

const roomFor = (db, user) => {
  const a = groupAllowance(db, user);
  return a.joined < a.joinLimit;
};

/**
 * With a group's code (typed, or its link): joins at once ("Anyone with the code joins") or asks the
 * owner ("Ask me first"). Returns { joined } | { asked } | { error: 'not_found' | 'already' | 'full' | 'asked' }.
 */
export function joinWithCode(db, user, group, { now = new Date() } = {}) {
  if (!group) return { error: 'not_found' };
  if (isMember(db, group.id, user.id)) return { error: 'already' };
  if (!roomFor(db, user)) return { error: 'full' };
  if (group.join_mode === 'open') {
    addMember(db, group.id, user.id, now);
    notifyManagers(db, group.id, { kind: 'group_joined', text: `{actor} joined ${group.name}.`, link: `/groups/${group.id}`, actorId: user.id }, { now }, user.id);
    return { joined: true };
  }
  if (db.prepare('SELECT 1 FROM group_requests WHERE group_id = ? AND user_id = ?').get(group.id, user.id)) return { error: 'asked' };
  db.prepare('INSERT INTO group_requests (group_id, user_id, created_at) VALUES (?, ?, ?)').run(group.id, user.id, iso(now));
  notifyManagers(db, group.id, { kind: 'group_request', text: `{actor} asked to join ${group.name}.`, link: `/groups/${group.id}#requests`, actorId: user.id }, { now });
  return { asked: true };
}

/** The owner or a co-admin answers an "ask to join"; the other managers hear who joined. Returns 'approved' | 'declined' | 'full' (kept: they're in too many groups) | null. */
export function answerRequest(db, group, userId, approve, { now = new Date(), by = null } = {}) {
  if (!db.prepare('SELECT 1 FROM group_requests WHERE group_id = ? AND user_id = ?').get(group.id, userId)) return null;
  if (approve && !roomFor(db, { id: userId })) return 'full';
  if (approve) {
    addMember(db, group.id, userId, now);
    notify(db, userId, { kind: 'group_joined', text: `You're in ${group.name}.`, link: `/groups/${group.id}` }, { now });
    for (const id of managersOf(db, group.id)) {
      if (id !== by && id !== userId) notify(db, id, { kind: 'group_joined', text: `{actor} joined ${group.name}.`, link: `/groups/${group.id}`, actorId: userId }, { now });
    }
    return 'approved';
  }
  db.prepare('DELETE FROM group_requests WHERE group_id = ? AND user_id = ?').run(group.id, userId);
  return 'declined';
}

/** A member invites one of their Park Pals. Returns { ok } | { error: 'not_pal' | 'already' | 'invited' }. */
export function invitePal(db, from, group, palId, { now = new Date() } = {}) {
  if (!areFriends(db, from.id, palId)) return { error: 'not_pal' };
  if (isMember(db, group.id, palId)) return { error: 'already' };
  const { changes } = db.prepare('INSERT OR IGNORE INTO group_invites (group_id, to_user, from_user, created_at) VALUES (?, ?, ?, ?)')
    .run(group.id, palId, from.id, iso(now));
  if (!changes) return { error: 'invited' };
  notify(db, palId, { kind: 'group_invite', text: `{actor} invited you to join ${group.name}.`, link: `/groups?invite=${group.id}#invites`, actorId: from.id }, { now });
  return { ok: true };
}

export const invitesFor = (db, userId) => db.prepare(`SELECT g.id, g.name, g.emoji, g.description, u.display_name AS from_name, i.as_owner,
    (SELECT COUNT(*) FROM group_members m WHERE m.group_id = g.id) AS members
  FROM group_invites i JOIN member_groups g ON g.id = i.group_id JOIN users u ON u.id = i.from_user
  WHERE i.to_user = ? ORDER BY i.created_at DESC`).all(userId);

/** Accept or decline an invite. Declining tells nobody. Returns { joined } | { declined } | { error }. */
export function answerInvite(db, user, groupId, accept, { now = new Date() } = {}) {
  const invite = db.prepare('SELECT * FROM group_invites WHERE group_id = ? AND to_user = ?').get(groupId, user.id);
  if (!invite) return { error: 'not_found' };
  if (!accept) {
    db.prepare('DELETE FROM group_invites WHERE group_id = ? AND to_user = ?').run(groupId, user.id);
    return { declined: true };
  }
  if (!invite.by_admin && !roomFor(db, user)) return { error: 'full' }; // an admin's invite ignores limits
  const before = db.prepare('SELECT id, name, owner_id FROM member_groups WHERE id = ?').get(groupId);
  db.transaction(() => {
    addMember(db, groupId, user.id, now);
    // Invited "to own it" by the admin who started it: they take over, and the admin steps out.
    if (invite.as_owner && before?.owner_id === invite.from_user) {
      db.prepare('UPDATE member_groups SET owner_id = ? WHERE id = ?').run(user.id, groupId);
      db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(groupId, invite.from_user);
    }
  })();
  const group = db.prepare('SELECT id, name, owner_id FROM member_groups WHERE id = ?').get(groupId);
  if (group) notifyManagers(db, group.id, { kind: 'group_joined', text: `{actor} joined ${group.name}.`, link: `/groups/${group.id}`, actorId: user.id }, { now }, user.id);
  return { joined: true };
}

/** Leaving: an owner hands the group to a co-admin, else the longest-standing member; the last one out ends it. */
export function leaveGroup(db, user, group) {
  db.transaction(() => {
    db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(group.id, user.id);
    if (group.owner_id === user.id) handOn(db, group.id, user.id);
  })();
}

function handOn(db, groupId, leaverId) {
  // Co-admins first, then the longest-standing member.
  const next = db.prepare(`SELECT user_id FROM group_members WHERE group_id = ? AND user_id != ?
    ORDER BY role = 'admin' DESC, joined_at, user_id LIMIT 1`).pluck().get(groupId, leaverId);
  if (next) {
    db.prepare('UPDATE member_groups SET owner_id = ? WHERE id = ?').run(next, groupId);
    db.prepare("UPDATE group_members SET role = 'member' WHERE group_id = ? AND user_id = ?").run(groupId, next);
  } else db.prepare('DELETE FROM member_groups WHERE id = ?').run(groupId);
}

/** Before an account is deleted: groups it owns pass to their longest-standing member, or end. */
export function handOnGroupsOf(db, userId) {
  for (const id of db.prepare('SELECT id FROM member_groups WHERE owner_id = ?').pluck().all(userId)) handOn(db, id, userId);
}

/** The owner removes anyone else; a co-admin removes members who aren't the owner or a co-admin. */
export function removeMember(db, group, userId) {
  if (userId === group.owner_id) return false;
  const role = db.prepare('SELECT role FROM group_members WHERE group_id = ? AND user_id = ?').pluck().get(group.id, userId);
  if (!role || (role === 'admin' && !group.is_owner)) return false;
  return db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(group.id, userId).changes > 0;
}

/**
 * The owner (or a site admin) makes a member a co-admin, or a co-admin a member again.
 * Returns 'changed' | 'same' (they already were) | null (not a member, or the owner).
 */
export function setMemberRole(db, group, userId, role) {
  if (userId === group.owner_id || !['member', 'admin'].includes(role)) return null;
  const now = db.prepare('SELECT role FROM group_members WHERE group_id = ? AND user_id = ?').pluck().get(group.id, userId);
  if (!now) return null;
  if (now === role) return 'same';
  db.prepare('UPDATE group_members SET role = ? WHERE group_id = ? AND user_id = ?').run(role, group.id, userId);
  return 'changed';
}

export function transferOwnership(db, group, userId) {
  if (!isMember(db, group.id, userId) || userId === group.owner_id) return false;
  db.transaction(() => {
    db.prepare('UPDATE member_groups SET owner_id = ? WHERE id = ?').run(userId, group.id);
    db.prepare("UPDATE group_members SET role = 'member' WHERE group_id = ? AND user_id = ?").run(group.id, userId);
    // The one who handed it on stays on as a co-admin.
    if (group.owner_id) db.prepare("UPDATE group_members SET role = 'admin' WHERE group_id = ? AND user_id = ?").run(group.id, group.owner_id);
  })();
  return true;
}

/**
 * The owner (or an admin) ends the group. Members keep any badges it earned (M36), and hear it
 * ended: everyone but the owner when the owner ends it, everyone when an admin does.
 */
export function endGroup(db, group, { now = new Date(), byAdmin = false } = {}) {
  db.transaction(() => {
    for (const id of db.prepare('SELECT user_id FROM group_members WHERE group_id = ? AND user_id IS NOT ?').pluck().all(group.id, byAdmin ? null : group.owner_id)) {
      notify(db, id, { kind: 'group_ended', text: `${group.name} has ended. Any badges you earned together are yours to keep.`, link: '/groups' }, { now });
    }
    db.prepare('DELETE FROM member_groups WHERE id = ?').run(group.id);
  })();
}

/**
 * The group page's people: display names and counts only (parks stamped, check-ins, badges,
 * level), best first. No locations, photos, reviews or visits, whatever anyone's visibility.
 */
export function memberBoard(db, groupId) {
  return db.prepare(`SELECT u.id, u.display_name, u.handle, gm.joined_at, gm.role,
      (SELECT COUNT(DISTINCT v.park_id) FROM visits v WHERE v.user_id = u.id) AS parks,
      (SELECT COUNT(*) FROM visits v WHERE v.user_id = u.id) AS checkins,
      (SELECT COUNT(*) FROM user_badges ub WHERE ub.user_id = u.id) AS badges
    FROM group_members gm JOIN users u ON u.id = gm.user_id WHERE gm.group_id = ?`).all(groupId)
    .map((m) => ({ ...m, level: levelFor(totalPoints(db, m.id)).name }))
    .sort((a, b) => b.parks - a.parks || b.checkins - a.checkins || a.display_name.localeCompare(b.display_name));
}

export const requestsFor = (db, groupId) => db.prepare(`SELECT u.id, u.display_name, r.created_at FROM group_requests r
  JOIN users u ON u.id = r.user_id WHERE r.group_id = ? ORDER BY r.created_at`).all(groupId);

/** Groups this member has asked to join and is waiting on (oldest first). */
export const myRequests = (db, userId) => db.prepare(`SELECT g.id, g.name, g.emoji, r.created_at FROM group_requests r
  JOIN member_groups g ON g.id = r.group_id WHERE r.user_id = ? ORDER BY r.created_at, g.id`).all(userId);

/** Pals this member could invite to this group (not in it, not already invited). */
export const invitablePals = (db, groupId, userId) => db.prepare(`SELECT u.id, u.display_name FROM users u
  WHERE u.id IN (SELECT user_b FROM pal_links WHERE user_a = ? UNION SELECT user_a FROM pal_links WHERE user_b = ?)
    AND u.id NOT IN (SELECT user_id FROM group_members WHERE group_id = ?)
    AND u.id NOT IN (SELECT to_user FROM group_invites WHERE group_id = ?)
  ORDER BY u.display_name COLLATE NOCASE`).all(userId, userId, groupId, groupId);

/** Admin › Members: set (or clear, with null) a member's group limits. */
export function setGroupLimits(db, userId, { create, join }) {
  const n = (v) => {
    const s = String(v ?? '').trim();
    if (s === '') return { value: null };
    const x = Number(s);
    return Number.isInteger(x) && x >= 0 && x <= 50 ? { value: x } : { error: 'Enter a whole number from 0 to 50, or leave it empty.' };
  };
  const c = n(create);
  const j = n(join);
  const errors = {};
  if (c.error) errors.group_create_limit = c.error;
  if (j.error) errors.group_join_limit = j.error;
  if (Object.keys(errors).length) return { errors };
  db.prepare('UPDATE users SET group_create_limit = ?, group_join_limit = ? WHERE id = ?').run(c.value, j.value, userId);
  return { ok: true };
}

/** Admin › Groups: every group (or those whose name has `q`), with its owner and member count. */
export const allGroupsForAdmin = (db, { q = '' } = {}) => db.prepare(`SELECT g.*, u.display_name AS owner_name,
    (SELECT COUNT(*) FROM group_members m WHERE m.group_id = g.id) AS members,
    (SELECT COUNT(*) FROM group_requests r WHERE r.group_id = g.id) AS requests
  FROM member_groups g LEFT JOIN users u ON u.id = g.owner_id
  WHERE instr(lower(g.name), lower(?)) > 0 ORDER BY g.name COLLATE NOCASE, g.id`).all(String(q).trim());

/** Admin › Groups › one group, with its owner's name; null if there's no such group. */
export const groupForAdmin = (db, groupId) => db.prepare(`SELECT g.*, u.display_name AS owner_name FROM member_groups g
  LEFT JOIN users u ON u.id = g.owner_id WHERE g.id = ?`).get(groupId) || null;

/** The groups a member is in, for Admin › Members › Groups. */
export const groupsOfMember = (db, userId) => db.prepare(`SELECT g.id, g.name, g.emoji, (g.owner_id = ?) AS is_owner, gm.role FROM group_members gm
  JOIN member_groups g ON g.id = gm.group_id WHERE gm.user_id = ? ORDER BY g.name COLLATE NOCASE`).all(userId, userId);

/**
 * An admin takes someone out of a group. Taking out the owner hands the group on, as if they left;
 * the last one out ends it, and they hear it ended. Returns 'removed' | 'ended' | null (they weren't in it).
 */
export function adminRemoveMember(db, group, userId, { now = new Date() } = {}) {
  if (!isMember(db, group.id, userId)) return null;
  const last = db.prepare('SELECT COUNT(*) FROM group_members WHERE group_id = ?').pluck().get(group.id) === 1;
  if (last) {
    endGroup(db, group, { now, byAdmin: true });
    return 'ended';
  }
  leaveGroup(db, { id: userId }, group);
  return 'removed';
}

/** A member by email or @handle (Admin › Groups), else null. */
export function memberByContact(db, input) {
  const v = String(input ?? '').trim();
  if (!v) return null;
  return db.prepare('SELECT id, display_name, handle FROM users WHERE lower(email) = lower(?) OR lower(handle) = lower(?)')
    .get(v, v.replace(/^@/, '')) || null;
}

/**
 * An admin invites a member to a group. They accept or decline as with any invite, whatever their
 * group limits. asOwner: they become the owner when they accept. Returns { ok } | { error: 'already' }.
 */
export function adminInvite(db, admin, group, userId, { asOwner = false, now = new Date() } = {}) {
  if (isMember(db, group.id, userId)) return { error: 'already' };
  // Sending it again (say, they lost the notification) never undoes an invite to run the group.
  asOwner = asOwner || Boolean(db.prepare('SELECT as_owner FROM group_invites WHERE group_id = ? AND to_user = ?').pluck().get(group.id, userId));
  db.prepare(`INSERT INTO group_invites (group_id, to_user, from_user, created_at, by_admin, as_owner) VALUES (?, ?, ?, ?, 1, ?)
    ON CONFLICT (group_id, to_user) DO UPDATE SET from_user = excluded.from_user, created_at = excluded.created_at, by_admin = 1, as_owner = excluded.as_owner`)
    .run(group.id, userId, admin.id, iso(now), asOwner ? 1 : 0);
  notify(db, userId, {
    kind: 'group_invite', text: asOwner ? `{actor} started ${group.name} for you to run. Join to take it over.` : `{actor} invited you to join ${group.name}.`,
    link: `/groups?invite=${group.id}#invites`, actorId: admin.id,
  }, { now });
  return { ok: true };
}

/**
 * An admin starts a group, whatever their own limits. They own it until the owner they chose (if
 * not themselves) accepts the invite to run it. Returns { group, ownerInvited } | { errors, values }.
 */
export function adminCreateGroup(db, admin, form, { now = new Date() } = {}) {
  const { errors, values } = validate(form);
  const ownerInput = String(form.owner ?? '').trim();
  const owner = ownerInput ? memberByContact(db, ownerInput) : admin;
  if (!owner) errors.owner = 'No member has that email or handle.';
  if (Object.keys(errors).length) return { errors, values: { ...values, owner: ownerInput } };
  const group = db.transaction(() => {
    const id = db.prepare('INSERT INTO member_groups (name, emoji, description, owner_id, code, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(values.name, values.emoji, values.description, admin.id, uniqueCode(db), iso(now)).lastInsertRowid;
    db.prepare('INSERT INTO group_members (group_id, user_id, joined_at) VALUES (?, ?, ?)').run(id, admin.id, iso(now));
    return db.prepare('SELECT * FROM member_groups WHERE id = ?').get(id);
  })();
  if (owner.id === admin.id) return { group, ownerInvited: false };
  adminInvite(db, admin, group, owner.id, { asOwner: true, now });
  return { group, ownerInvited: true };
}

/** Invites still open for a group, for Admin › Groups. */
export const openInvites = (db, groupId) => db.prepare(`SELECT u.id, u.display_name, u.handle, i.created_at, i.as_owner, f.display_name AS from_name
  FROM group_invites i JOIN users u ON u.id = i.to_user LEFT JOIN users f ON f.id = i.from_user WHERE i.group_id = ? ORDER BY i.created_at`).all(groupId);
