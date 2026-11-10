CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY NOT NULL,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS auth_limits (
  key TEXT PRIMARY KEY NOT NULL,
  attempts INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS quizzes (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Của bạn',
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','ready')),
  version INTEGER NOT NULL DEFAULT 1,
  writer TEXT NOT NULL,
  origin_key TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS quizzes_owner_state_idx ON quizzes(owner_id, deleted_at, status, updated_at);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS quizzes_owner_origin_idx ON quizzes(owner_id, origin_key);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS quiz_questions (
  quiz_id TEXT NOT NULL REFERENCES quizzes(id),
  position INTEGER NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY(quiz_id, position)
);
