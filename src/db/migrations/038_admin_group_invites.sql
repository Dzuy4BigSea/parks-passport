-- Admins start groups and invite members (SPEC Flow 23). An admin's invite ignores the member's
-- group limits, and one made "to own it" hands the group to them when they accept (the admin, who
-- held it until then, leaves).
ALTER TABLE group_invites ADD COLUMN by_admin INTEGER NOT NULL DEFAULT 0;
ALTER TABLE group_invites ADD COLUMN as_owner INTEGER NOT NULL DEFAULT 0;
