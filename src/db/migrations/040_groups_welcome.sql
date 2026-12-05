-- The "You can start groups" email (SPEC Flow 23) goes once per member: when it was sent.
-- Members who are already Troop Leaders count as sent, so nobody gets it late.
ALTER TABLE users ADD COLUMN groups_welcome_at TEXT;
UPDATE users SET groups_welcome_at = CURRENT_TIMESTAMP
  WHERE id IN (SELECT ub.user_id FROM user_badges ub JOIN badges b ON b.id = ub.badge_id WHERE b.slug = 'troop-leader');
