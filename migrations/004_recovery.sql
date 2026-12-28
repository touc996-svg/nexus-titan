CREATE TABLE password_recovery(
 user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 digest TEXT NOT NULL UNIQUE,
 expires INTEGER NOT NULL,
 created INTEGER NOT NULL
);
PRAGMA user_version=4;
