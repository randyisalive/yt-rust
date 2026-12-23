use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tracing::info;

use crate::error::Result;
use crate::models::{Account, WatchProgress};

pub const CURRENT_SCHEMA_VERSION: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DbHealth {
    pub path: String,
    pub journal_mode: String,
    pub synchronous_mode: String,
    pub schema_version: u32,
    pub page_count: u64,
    pub size_bytes: u64,
    pub counts: TableCounts,
    pub is_healthy: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableCounts {
    pub accounts: u64,
    pub channels: u64,
    pub videos: u64,
    pub feed_items: u64,
    pub watch_progress: u64,
}

/// L2 persistent SQLite database configured in WAL mode for fast concurrent reads/writes.
#[derive(Clone)]
pub struct Database {
    conn: Arc<Mutex<Connection>>,
    path: PathBuf,
}

impl Database {
    pub fn open(path: impl AsRef<Path>) -> Result<Self> {
        let path = path.as_ref().to_path_buf();
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }

        let conn = Connection::open(&path)?;
        configure_connection(&conn)?;
        run_migrations(&conn)?;

        info!(path = %path.display(), schema_version = CURRENT_SCHEMA_VERSION, "SQLite WAL database initialized");

        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
            path,
        })
    }

    pub fn open_in_memory() -> Result<Self> {
        let conn = Connection::open_in_memory()?;
        configure_connection(&conn)?;
        run_migrations(&conn)?;
        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
            path: PathBuf::from(":memory:"),
        })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn health(&self) -> Result<DbHealth> {
        let conn = self.conn.lock().expect("database mutex poisoned");

        let journal_mode: String =
            conn.query_row("PRAGMA journal_mode;", [], |row| row.get(0))?;
        let sync_int: i64 = conn.query_row("PRAGMA synchronous;", [], |row| row.get(0))?;
        let synchronous_mode = match sync_int {
            0 => "OFF",
            1 => "NORMAL",
            2 => "FULL",
            3 => "EXTRA",
            _ => "UNKNOWN",
        }
        .to_string();

        let page_count: i64 = conn.query_row("PRAGMA page_count;", [], |row| row.get(0))?;
        let page_size: i64 = conn.query_row("PRAGMA page_size;", [], |row| row.get(0))?;
        let schema_version: u32 = conn
            .query_row(
                "SELECT value FROM meta WHERE key = 'schema_version';",
                [],
                |row| row.get::<_, String>(0),
            )
            .optional()?
            .and_then(|v| v.parse::<u32>().ok())
            .unwrap_or(0);

        let counts = TableCounts {
            accounts: count_rows(&conn, "accounts")?,
            channels: count_rows(&conn, "channels")?,
            videos: count_rows(&conn, "videos")?,
            feed_items: count_rows(&conn, "feed_items")?,
            watch_progress: count_rows(&conn, "watch_progress")?,
        };

        let size_bytes = (page_count.max(0) as u64) * (page_size.max(0) as u64);

        Ok(DbHealth {
            path: self.path.display().to_string(),
            journal_mode: journal_mode.to_uppercase(),
            synchronous_mode,
            schema_version,
            page_count: page_count.max(0) as u64,
            size_bytes,
            counts,
            is_healthy: schema_version == CURRENT_SCHEMA_VERSION,
        })
    }

    pub fn upsert_account(&self, account: &Account) -> Result<()> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.execute(
            "INSERT INTO accounts (id, display_name, handle, avatar_url, is_premium, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(id) DO UPDATE SET
                display_name = excluded.display_name,
                handle = excluded.handle,
                avatar_url = excluded.avatar_url,
                is_premium = excluded.is_premium,
                updated_at = excluded.updated_at;",
            params![
                account.id,
                account.display_name,
                account.handle,
                account.avatar_url,
                account.is_premium as i64,
                account.updated_at,
            ],
        )?;
        Ok(())
    }

    pub fn get_active_account(&self) -> Result<Option<Account>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.query_row(
            "SELECT id, display_name, handle, avatar_url, is_premium, updated_at
             FROM accounts
             ORDER BY updated_at DESC
             LIMIT 1;",
            [],
            |row| {
                Ok(Account {
                    id: row.get(0)?,
                    display_name: row.get(1)?,
                    handle: row.get(2)?,
                    avatar_url: row.get(3)?,
                    is_premium: row.get::<_, i64>(4)? != 0,
                    updated_at: row.get(5)?,
                })
            },
        )
        .optional()
        .map_err(Into::into)
    }

    /// Wipes all user-specific tables on Sign Out while preserving database schema.
    pub fn clear_user_data(&self) -> Result<()> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.execute_batch(
            "
            DELETE FROM feed_items;
            DELETE FROM videos;
            DELETE FROM channels;
            DELETE FROM watch_progress;
            DELETE FROM accounts;
            ",
        )?;
        Ok(())
    }

    pub fn upsert_watch_progress(&self, progress: &WatchProgress) -> Result<()> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.execute(
            "INSERT INTO watch_progress (
                video_id, channel_id, watched_seconds, duration_seconds,
                percent, is_watched, last_watched_at, synced_to_google
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
            ON CONFLICT(video_id) DO UPDATE SET
                channel_id = COALESCE(excluded.channel_id, watch_progress.channel_id),
                watched_seconds = excluded.watched_seconds,
                duration_seconds = excluded.duration_seconds,
                percent = excluded.percent,
                is_watched = excluded.is_watched,
                last_watched_at = excluded.last_watched_at,
                synced_to_google = excluded.synced_to_google;",
            params![
                progress.video_id,
                progress.channel_id,
                progress.watched_seconds as i64,
                progress.duration_seconds as i64,
                progress.percent as i64,
                progress.is_watched as i64,
                progress.last_watched_at,
                progress.synced_to_google as i64,
            ],
        )?;
        Ok(())
    }

    pub fn get_watch_progress(&self, video_id: &str) -> Result<Option<WatchProgress>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.query_row(
            "SELECT video_id, channel_id, watched_seconds, duration_seconds,
                    percent, is_watched, last_watched_at, synced_to_google
             FROM watch_progress WHERE video_id = ?1;",
            params![video_id],
            |row| {
                Ok(WatchProgress {
                    video_id: row.get(0)?,
                    channel_id: row.get(1)?,
                    watched_seconds: row.get::<_, i64>(2)?.max(0) as u64,
                    duration_seconds: row.get::<_, i64>(3)?.max(0) as u64,
                    percent: row.get::<_, i64>(4)?.clamp(0, 100) as u8,
                    is_watched: row.get::<_, i64>(5)? != 0,
                    last_watched_at: row.get(6)?,
                    synced_to_google: row.get::<_, i64>(7)? != 0,
                })
            },
        )
        .optional()
        .map_err(Into::into)
    }
}

fn configure_connection(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA temp_store = MEMORY;
        PRAGMA mmap_size = 268435456;
        PRAGMA foreign_keys = ON;
        PRAGMA busy_timeout = 5000;
        ",
    )?;
    Ok(())
}

fn run_migrations(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS accounts (
            id TEXT PRIMARY KEY,
            display_name TEXT NOT NULL,
            handle TEXT,
            avatar_url TEXT,
            is_premium INTEGER NOT NULL DEFAULT 0,
            updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS channels (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            handle TEXT,
            avatar_url TEXT,
            banner_url TEXT,
            subscriber_count_text TEXT,
            is_subscribed INTEGER NOT NULL DEFAULT 0,
            has_new_content INTEGER NOT NULL DEFAULT 0,
            is_live INTEGER NOT NULL DEFAULT 0,
            updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS videos (
            id TEXT PRIMARY KEY,
            channel_id TEXT,
            channel_title TEXT,
            channel_avatar_url TEXT,
            title TEXT NOT NULL,
            thumbnail_url TEXT,
            duration_seconds INTEGER,
            duration_text TEXT,
            view_count_text TEXT,
            published_text TEXT,
            is_live INTEGER NOT NULL DEFAULT 0,
            is_short INTEGER NOT NULL DEFAULT 0,
            percent_watched INTEGER NOT NULL DEFAULT 0,
            updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS feed_items (
            feed_kind TEXT NOT NULL,
            scope_key TEXT NOT NULL DEFAULT '',
            position INTEGER NOT NULL,
            video_id TEXT NOT NULL,
            fetched_at INTEGER NOT NULL,
            PRIMARY KEY (feed_kind, scope_key, position)
        );

        CREATE INDEX IF NOT EXISTS idx_feed_items_video ON feed_items(video_id);
        CREATE INDEX IF NOT EXISTS idx_videos_channel ON videos(channel_id);

        CREATE TABLE IF NOT EXISTS watch_progress (
            video_id TEXT PRIMARY KEY,
            channel_id TEXT,
            watched_seconds INTEGER NOT NULL DEFAULT 0,
            duration_seconds INTEGER NOT NULL DEFAULT 0,
            percent INTEGER NOT NULL DEFAULT 0,
            is_watched INTEGER NOT NULL DEFAULT 0,
            last_watched_at INTEGER NOT NULL,
            synced_to_google INTEGER NOT NULL DEFAULT 0
        );

        CREATE INDEX IF NOT EXISTS idx_watch_progress_channel ON watch_progress(channel_id);
        CREATE INDEX IF NOT EXISTS idx_watch_progress_recent ON watch_progress(last_watched_at DESC);
        ",
    )?;

    conn.execute(
        "INSERT INTO meta (key, value) VALUES ('schema_version', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
        params![CURRENT_SCHEMA_VERSION.to_string()],
    )?;

    Ok(())
}

fn count_rows(conn: &Connection, table: &str) -> Result<u64> {
    let sql = format!("SELECT COUNT(*) FROM {table};");
    let count: i64 = conn.query_row(&sql, [], |row| row.get(0))?;
    Ok(count.max(0) as u64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn initializes_schema_and_reports_health() {
        let db = Database::open_in_memory().expect("open in-memory db");
        let health = db.health().expect("db health");
        assert!(health.is_healthy);
        assert_eq!(health.schema_version, CURRENT_SCHEMA_VERSION);
        assert_eq!(health.counts.watch_progress, 0);
    }

    #[test]
    fn upserts_and_reads_watch_progress() {
        let db = Database::open_in_memory().expect("open in-memory db");
        let sample = WatchProgress {
            video_id: "dQw4w9WgXcQ".into(),
            channel_id: Some("UCuAXFkgsw1L7xaCfnd5JJOw".into()),
            watched_seconds: 106,
            duration_seconds: 212,
            percent: 50,
            is_watched: false,
            last_watched_at: 1_766_500_000,
            synced_to_google: true,
        };

        db.upsert_watch_progress(&sample).expect("upsert");
        let loaded = db
            .get_watch_progress("dQw4w9WgXcQ")
            .expect("get")
            .expect("exists");
        assert_eq!(loaded.percent, 50);
        assert_eq!(loaded.watched_seconds, 106);
        assert!(loaded.synced_to_google);
    }
}
