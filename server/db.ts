// Storage interface shared by the Cloudflare Durable Object (production) and
// better-sqlite3 (tests and scripts). Only a small synchronous subset is used.

export interface Stmt {
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
  run(...params: unknown[]): unknown;
}

export interface DB {
  prepare(sql: string): Stmt;
  /** Runs one or more statements without parameters. */
  exec(sql: string): void;
  transaction<T>(fn: () => T): () => T;
}

export function migrate(db: DB) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS records (
      id TEXT PRIMARY KEY,
      collection TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      done INTEGER NOT NULL DEFAULT 0,
      done_at TEXT,
      last_done TEXT,
      due_date TEXT,
      comment TEXT NOT NULL DEFAULT '',
      data TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS records_collection ON records(collection, deleted_at);
    CREATE INDEX IF NOT EXISTS records_due ON records(due_date);

    CREATE TABLE IF NOT EXISTS activity (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_id TEXT NOT NULL,
      ts TEXT NOT NULL,
      source TEXT NOT NULL,
      actor TEXT,
      action TEXT NOT NULL,
      collection TEXT,
      record_id TEXT,
      summary TEXT NOT NULL DEFAULT '',
      before_json TEXT,
      after_json TEXT,
      undone_at TEXT
    );
    CREATE INDEX IF NOT EXISTS activity_record ON activity(record_id);
    CREATE INDEX IF NOT EXISTS activity_batch ON activity(batch_id);
    CREATE INDEX IF NOT EXISTS activity_ts ON activity(ts);

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      user_agent TEXT
    );
    CREATE TABLE IF NOT EXISTS magic_links (
      token_hash TEXT PRIMARY KEY,
      expires_at TEXT NOT NULL,
      used_at TEXT
    );
    CREATE TABLE IF NOT EXISTS passkeys (
      id TEXT PRIMARY KEY,
      public_key TEXT NOT NULL,
      counter INTEGER NOT NULL DEFAULT 0,
      transports TEXT,
      name TEXT,
      created_at TEXT NOT NULL,
      last_used_at TEXT
    );
    CREATE TABLE IF NOT EXISTS kv (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
}
