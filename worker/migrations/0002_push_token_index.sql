-- One registration per push token (Task 19 follow-up): a saved registration
-- deletes other installs with the same token, which upsertRegistration finds
-- through this index.
CREATE INDEX registrations_push_token ON registrations (push_token);
