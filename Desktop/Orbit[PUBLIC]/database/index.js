'use strict';
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const ROOT = path.resolve(__dirname, '..');
const DB_PATH = process.env.ORBIT_DB || path.join(ROOT, 'database', 'orbit.db');

// Each migration runs once, inside a transaction, tracked via PRAGMA user_version.
const MIGRATIONS = [
  // v1 — core schema
  `
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE strategies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    description TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE trades (
    id TEXT PRIMARY KEY,
    trade_date TEXT,
    instrument TEXT CHECK (instrument IS NULL OR instrument IN ('NQ','ES')),
    direction TEXT CHECK (direction IS NULL OR direction IN ('Long','Short')),
    result TEXT CHECK (result IS NULL OR result IN ('Win','Loss','Breakeven')),
    session TEXT CHECK (session IS NULL OR session IN ('Asian','London','NY AM','NY PM','Other')),
    strategy TEXT,
    entry_price REAL,
    exit_price REAL,
    stop_price REAL,
    target_price REAL,
    contracts REAL,
    entry_time TEXT,
    exit_time TEXT,
    duration_min REAL,
    points REAL,
    points_source TEXT,
    ticks REAL,
    risk_amount REAL,
    pnl_dollars REAL,
    pnl_source TEXT,
    why_entered TEXT,
    why_exited TEXT,
    confirmations TEXT,
    market_conditions TEXT,
    news_context TEXT,
    did_well TEXT,
    did_wrong TEXT,
    learned TEXT,
    emotional_state TEXT,
    mistakes TEXT,
    tags TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX idx_trades_date ON trades(trade_date);
  CREATE INDEX idx_trades_instrument ON trades(instrument);
  CREATE INDEX idx_trades_result ON trades(result);
  CREATE INDEX idx_trades_session ON trades(session);
  CREATE INDEX idx_trades_strategy ON trades(strategy);

  CREATE TABLE trade_screenshots (
    id TEXT PRIMARY KEY,
    trade_id TEXT NOT NULL REFERENCES trades(id) ON DELETE CASCADE,
    phase TEXT NOT NULL CHECK (phase IN ('before','during','after')),
    filename TEXT NOT NULL,
    original_name TEXT,
    mime TEXT,
    size_bytes INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX idx_shots_trade ON trade_screenshots(trade_id);

  CREATE TABLE news_sources (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    url TEXT NOT NULL UNIQUE,
    publisher TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    is_builtin INTEGER NOT NULL DEFAULT 0,
    last_status TEXT,
    last_error TEXT,
    last_fetched_at TEXT,
    last_item_count INTEGER
  );

  CREATE TABLE news_articles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    url TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    publisher TEXT,
    source_id INTEGER REFERENCES news_sources(id) ON DELETE SET NULL,
    published_at TEXT,
    summary TEXT,
    category TEXT,
    nq_relevance TEXT,
    es_relevance TEXT,
    fetched_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX idx_news_pub ON news_articles(published_at);
  CREATE INDEX idx_news_cat ON news_articles(category);

  CREATE TABLE economic_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    event_type TEXT,
    event_date TEXT NOT NULL,
    event_time_et TEXT,
    previous_value TEXT,
    forecast_value TEXT,
    actual_value TEXT,
    importance TEXT CHECK (importance IS NULL OR importance IN ('High','Medium','Low')),
    explanation TEXT,
    nq_note TEXT,
    es_note TEXT,
    source TEXT,
    source_url TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (name, event_date, event_time_et)
  );
  CREATE INDEX idx_events_date ON economic_events(event_date);

  CREATE TABLE market_data (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol TEXT NOT NULL CHECK (symbol IN ('NQ','ES')),
    ts TEXT NOT NULL,
    trade_date TEXT NOT NULL,
    is_intraday INTEGER NOT NULL DEFAULT 0,
    open REAL, high REAL, low REAL, close REAL, volume REAL,
    batch_id TEXT,
    UNIQUE (symbol, ts)
  );
  CREATE INDEX idx_md_symbol_date ON market_data(symbol, trade_date);
  CREATE TABLE market_data_batches (
    id TEXT PRIMARY KEY,
    filename TEXT,
    source TEXT,
    timezone TEXT,
    rows_imported INTEGER,
    rows_skipped INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE historical_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_name TEXT NOT NULL,
    category TEXT,
    event_date TEXT NOT NULL,
    event_time_et TEXT,
    economic_context TEXT,
    nq_reaction TEXT,
    es_reaction TEXT,
    observations TEXT,
    source TEXT,
    source_url TEXT,
    research_notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX idx_hist_date ON historical_records(event_date);
  CREATE INDEX idx_hist_cat ON historical_records(category);

  CREATE TABLE session_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session TEXT NOT NULL,
    instrument TEXT,
    note TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE research_items (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    body TEXT,
    category TEXT NOT NULL DEFAULT 'General Market',
    tags TEXT,
    source_url TEXT,
    linked_trade_id TEXT REFERENCES trades(id) ON DELETE SET NULL,
    linked_event_id INTEGER REFERENCES economic_events(id) ON DELETE SET NULL,
    linked_news_id INTEGER REFERENCES news_articles(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX idx_research_cat ON research_items(category);

  CREATE TABLE bookmarks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_type TEXT NOT NULL CHECK (entity_type IN ('news','research','trade','historical','event')),
    entity_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (entity_type, entity_id)
  );

  CREATE TABLE obsidian_sync (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    file_path TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    source_hash TEXT,
    status TEXT NOT NULL DEFAULT 'synced',
    last_synced_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (entity_type, entity_id)
  );
  CREATE TABLE obsidian_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL DEFAULT (datetime('now')),
    level TEXT NOT NULL,
    message TEXT NOT NULL
  );

  CREATE TABLE notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    level TEXT NOT NULL DEFAULT 'info',
    message TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  `,
  // v2 — macro indicator observations (FRED, optional API key)
  `
  CREATE TABLE indicator_observations (
    series_id TEXT NOT NULL,
    obs_date TEXT NOT NULL,
    value REAL,
    fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (series_id, obs_date)
  );
  `,
];

function openDatabase(file = DB_PATH) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  migrate(db);
  return db;
}

function migrate(db) {
  const current = db.pragma('user_version', { simple: true });
  for (let v = current; v < MIGRATIONS.length; v++) {
    const run = db.transaction(() => {
      db.exec(MIGRATIONS[v]);
      db.pragma(`user_version = ${v + 1}`);
    });
    run();
  }
}

function schemaVersion(db) {
  return db.pragma('user_version', { simple: true });
}

module.exports = { openDatabase, migrate, schemaVersion, DB_PATH, ROOT, MIGRATION_COUNT: MIGRATIONS.length };
