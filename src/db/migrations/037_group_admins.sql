-- Group co-admins (SPEC Flow 23): the owner makes members co-admins, who answer requests, remove
-- members and set or stop goals. The owner stays in member_groups.owner_id.
ALTER TABLE group_members ADD COLUMN role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'admin'));
