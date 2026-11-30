// Notification center (SPEC Flow 8): a member's own list of what happened to them, newest first,
// behind the bell in the header. In the app only (no email or push). Private to the member.
// Text is written here, by the server; links are paths in this app. A notification that names
// another member (actor_id) goes away if that member deletes their account. Reaction notices
// (SPEC Flow 26) have no actor: they name whoever still reacts, and go when no one does.
import { reactionNoticeText } from './reactions.js';

export const KEEP = 200; // per member; older ones are dropped

export function notify(db, userId, { kind, text, link = '', actorId = null, ref = null }, { now = new Date() } = {}) {
  if (!userId) return null;
  const { lastInsertRowid } = db.prepare(`INSERT INTO notifications (user_id, kind, text, link, actor_id, created_at, ref) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(userId, kind, String(text).slice(0, 300), link, actorId, now.toISOString(), ref);
  db.prepare(`DELETE FROM notifications WHERE user_id = ? AND id NOT IN
    (SELECT id FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT ?)`).run(userId, userId, KEEP);
  return Number(lastInsertRowid);
}

export const unreadCount = (db, userId) => db.prepare('SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read_at IS NULL').pluck().get(userId);

export const PAGE_SIZE = 30;

// Group invites and join requests can be answered right here while they're open (SPEC Flow 23).
// The group comes from the notification's own link, which the server wrote. An invite or request
// counts for this notification only if it isn't newer than the notification, so an old one never
// answers a later re-invite, or a new group that reused a deleted group's id.
// state: 'open' | 'done' (answered: joined / let in) | 'answered' | 'gone' (group ended, or no longer mine to answer).
function withGroupAction(db, userId, n) {
  if (n.kind === 'group_invite') {
    const groupId = Number(/^\/groups\?invite=(\d+)#invites$/.exec(n.link)?.[1]) || null;
    if (!groupId) return n; // older notifications: just the link
    const exists = db.prepare('SELECT 1 FROM member_groups WHERE id = ? AND created_at <= ?').get(groupId, n.created_at);
    const open = exists && db.prepare('SELECT 1 FROM group_invites WHERE group_id = ? AND to_user = ? AND created_at <= ?').get(groupId, userId, n.created_at);
    const member = exists && db.prepare('SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?').get(groupId, userId);
    return { ...n, group: { kind: 'invite', id: groupId, state: !exists ? 'gone' : open ? 'open' : member ? 'done' : 'answered' } };
  }
  if (n.kind === 'group_request') {
    const groupId = Number(/^\/groups\/(\d+)#requests$/.exec(n.link)?.[1]) || null;
    if (!groupId || !n.actor_id) return n;
    // Still the owner's or a co-admin's to answer?
    const group = db.prepare(`SELECT 1 FROM member_groups g JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = ?
      WHERE g.id = ? AND g.created_at <= ? AND (g.owner_id = gm.user_id OR gm.role = 'admin')`).get(userId, groupId, n.created_at);
    if (!group) return { ...n, group: { kind: 'request', id: groupId, state: 'gone' } };
    const open = db.prepare('SELECT 1 FROM group_requests WHERE group_id = ? AND user_id = ? AND created_at <= ?').get(groupId, n.actor_id, n.created_at);
    const member = db.prepare('SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?').get(groupId, n.actor_id);
    return { ...n, group: { kind: 'request', id: groupId, userId: n.actor_id, state: open ? 'open' : member ? 'done' : 'answered' } };
  }
  return n;
}

/** A page of notifications, newest first: { items, hasMore }. */
export function listNotifications(db, userId, { page = 1 } = {}) {
  // A pal request carries its open request (if it's still open), so it can be answered right here.
  const rows = db.prepare(`SELECT n.id, n.kind, n.text, n.link, n.created_at, n.read_at, n.actor_id, n.ref, a.display_name AS actor,
      CASE WHEN n.kind = 'pal_request' THEN (SELECT r.id FROM pal_requests r WHERE r.from_user = n.actor_id AND r.to_user = n.user_id) END AS request_id,
      CASE WHEN n.kind = 'pal_request' THEN EXISTS (SELECT 1 FROM pal_links l WHERE (l.user_a = n.actor_id AND l.user_b = n.user_id)
        OR (l.user_b = n.actor_id AND l.user_a = n.user_id)) END AS now_pals
    FROM notifications n LEFT JOIN users a ON a.id = n.actor_id WHERE n.user_id = ?
    ORDER BY n.id DESC LIMIT ? OFFSET ?`).all(userId, PAGE_SIZE + 1, (Math.max(1, page) - 1) * PAGE_SIZE);
  // The other member's name as it is now (they may have changed it since).
  // A reaction notice is written as it is now: who still reacts, and with what (SPEC Flow 26).
  const items = rows.slice(0, PAGE_SIZE).map(({ actor, ...n }) => withGroupAction(db, userId, {
    ...n, text: n.kind === 'reaction' && n.ref ? reactionNoticeText(db, n.ref) || n.text : n.text.replace('{actor}', actor || 'Someone'),
  }));
  return { items, hasMore: rows.length > PAGE_SIZE };
}

export const markAllRead = (db, userId, { now = new Date() } = {}) =>
  db.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(now.toISOString(), userId).changes;
