import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function openDatabase(path = process.env.DATABASE_PATH || 'data/lulo.sqlite') {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, password TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('owner', 'partner')), permissions TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS single_owner ON users(role) WHERE role = 'owner';
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK(id = 1), markup INTEGER NOT NULL DEFAULT 40,
      payment TEXT NOT NULL DEFAULT '', privacy TEXT NOT NULL DEFAULT '',
      terms TEXT NOT NULL DEFAULT '', shipping TEXT NOT NULL DEFAULT '', warranty TEXT NOT NULL DEFAULT ''
    ) STRICT;
    INSERT OR IGNORE INTO settings (id) VALUES (1);
    CREATE TABLE IF NOT EXISTS images (
      id TEXT PRIMARY KEY, type TEXT NOT NULL, bytes BLOB NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL,
      material TEXT NOT NULL, fit TEXT NOT NULL, image TEXT NOT NULL, price INTEGER NOT NULL CHECK(price > 0),
      previous_price INTEGER CHECK(previous_price > price), cost INTEGER NOT NULL CHECK(cost >= 0),
      active INTEGER NOT NULL DEFAULT 1, demo INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE TABLE IF NOT EXISTS variants (
      id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id), size TEXT NOT NULL,
      stock INTEGER NOT NULL CHECK (stock >= 0), revision INTEGER NOT NULL DEFAULT 0,
      UNIQUE(product_id, size)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sales (
      id INTEGER PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, product_name TEXT NOT NULL,
      variant_id INTEGER NOT NULL REFERENCES variants(id), size TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK(quantity > 0), price INTEGER NOT NULL CHECK(price > 0),
      cost INTEGER NOT NULL CHECK(cost >= 0), method TEXT NOT NULL, note TEXT NOT NULL,
      user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL,
      voided_at TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS movements (
      id INTEGER PRIMARY KEY, variant_id INTEGER NOT NULL REFERENCES variants(id), delta INTEGER NOT NULL,
      reason TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL
    ) STRICT;
  `);
  transaction(db, () => {
    if (db.prepare('PRAGMA user_version').get().user_version === 0) {
      db.exec('ALTER TABLE products ADD COLUMN cost_known INTEGER NOT NULL DEFAULT 1 CHECK(cost_known IN (0, 1))');
      db.exec('PRAGMA user_version = 1');
    }
  });
  return db;
}

export function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
