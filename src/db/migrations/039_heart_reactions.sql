-- migrate:foreign-keys-off
-- Reactions are now a single ❤️ (SPEC Flow 26). Every earlier reaction (🎉🌳🔥👏☀️) becomes a
-- heart, and a pal who left several on one item keeps one heart there (their earliest).
-- The triggers from 034 are dropped first and recreated, since they name this table.
DROP TRIGGER reactions_visit_gone;
DROP TRIGGER reactions_photo_gone;
DROP TRIGGER reactions_badge_gone;
DROP TRIGGER reactions_pal_gone;
DROP TRIGGER reactions_notice_gone;

CREATE TABLE reactions_new (
  target_type TEXT NOT NULL CHECK (target_type IN ('visit', 'badge', 'photo')),
  target_id   INTEGER NOT NULL,              -- visits.id, badges.id (with owner_id) or photos.id
  owner_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reaction    TEXT NOT NULL CHECK (reaction IN ('heart')),
  created_at  TEXT NOT NULL,
  PRIMARY KEY (target_type, target_id, owner_id, user_id, reaction),
  CHECK (owner_id != user_id)
);
INSERT INTO reactions_new (target_type, target_id, owner_id, user_id, reaction, created_at)
  SELECT target_type, target_id, owner_id, user_id, 'heart', MIN(created_at)
  FROM reactions GROUP BY target_type, target_id, owner_id, user_id;
DROP TABLE reactions;
ALTER TABLE reactions_new RENAME TO reactions;
CREATE INDEX reactions_owner ON reactions (owner_id, target_type, target_id);

CREATE TRIGGER reactions_visit_gone AFTER DELETE ON visits BEGIN
  DELETE FROM reactions WHERE target_type = 'visit' AND target_id = OLD.id;
END;
CREATE TRIGGER reactions_photo_gone AFTER DELETE ON photos BEGIN
  DELETE FROM reactions WHERE target_type = 'photo' AND target_id = OLD.id;
END;
CREATE TRIGGER reactions_badge_gone AFTER DELETE ON user_badges BEGIN
  DELETE FROM reactions WHERE target_type = 'badge' AND target_id = OLD.badge_id AND owner_id = OLD.user_id;
END;
CREATE TRIGGER reactions_pal_gone AFTER DELETE ON pal_links BEGIN
  DELETE FROM reactions WHERE (owner_id = OLD.user_a AND user_id = OLD.user_b) OR (owner_id = OLD.user_b AND user_id = OLD.user_a);
END;
CREATE TRIGGER reactions_notice_gone AFTER DELETE ON reactions BEGIN
  DELETE FROM notifications WHERE user_id = OLD.owner_id
    AND ref = 'reaction:' || OLD.target_type || ':' || OLD.target_id || ':' || OLD.owner_id
    AND NOT EXISTS (SELECT 1 FROM reactions r WHERE r.target_type = OLD.target_type AND r.target_id = OLD.target_id AND r.owner_id = OLD.owner_id);
END;
