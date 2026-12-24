use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tracing::info;

use crate::error::Result;
use crate::models::{Account, Channel, FeedKind, VideoSummary, WatchProgress};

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
            DELETE FROM meta WHERE key LIKE 'cont:%' OR key LIKE 'fetched:%';
            ",
        )?;
        Ok(())
    }

    /// Saves a feed page transactionally into `videos` + `feed_items`, storing continuation token & fetch timestamp.
    pub fn save_feed_page(
        &self,
        kind: FeedKind,
        scope_key: &str,
        videos: &[VideoSummary],
        continuation: Option<&str>,
        fetched_at: i64,
        append: bool,
    ) -> Result<()> {
        let mut conn = self.conn.lock().expect("database mutex poisoned");
        let tx = conn.transaction()?;

        let mut start_pos: i64 = if append {
            tx.query_row(
                "SELECT COALESCE(MAX(position) + 1, 0) FROM feed_items WHERE feed_kind = ?1 AND scope_key = ?2;",
                params![kind.as_str(), scope_key],
                |row| row.get(0),
            )?
        } else {
            tx.execute(
                "DELETE FROM feed_items WHERE feed_kind = ?1 AND scope_key = ?2;",
                params![kind.as_str(), scope_key],
            )?;
            0
        };

        {
            let mut upsert_video = tx.prepare_cached(
                "INSERT INTO videos (
                    id, channel_id, channel_title, channel_avatar_url, title,
                    thumbnail_url, duration_seconds, duration_text, view_count_text,
                    published_text, is_live, is_short, percent_watched, updated_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
                ON CONFLICT(id) DO UPDATE SET
                    channel_id = COALESCE(excluded.channel_id, videos.channel_id),
                    channel_title = COALESCE(excluded.channel_title, videos.channel_title),
                    channel_avatar_url = COALESCE(excluded.channel_avatar_url, videos.channel_avatar_url),
                    title = excluded.title,
                    thumbnail_url = COALESCE(excluded.thumbnail_url, videos.thumbnail_url),
                    duration_seconds = COALESCE(excluded.duration_seconds, videos.duration_seconds),
                    duration_text = COALESCE(excluded.duration_text, videos.duration_text),
                    view_count_text = COALESCE(excluded.view_count_text, videos.view_count_text),
                    published_text = COALESCE(excluded.published_text, videos.published_text),
                    is_live = excluded.is_live,
                    is_short = excluded.is_short,
                    percent_watched = MAX(videos.percent_watched, excluded.percent_watched),
                    updated_at = excluded.updated_at;",
            )?;

            let mut insert_item = tx.prepare_cached(
                "INSERT INTO feed_items (feed_kind, scope_key, position, video_id, fetched_at)
                 VALUES (?1, ?2, ?3, ?4, ?5);",
            )?;

            for video in videos {
                upsert_video.execute(params![
                    video.id,
                    video.channel_id,
                    video.channel_title,
                    video.channel_avatar_url,
                    video.title,
                    video.thumbnail_url,
                    video.duration_seconds.map(|d| d as i64),
                    video.duration_text,
                    video.view_count_text,
                    video.published_text,
                    video.is_live as i64,
                    video.is_short as i64,
                    video.percent_watched as i64,
                    video.updated_at,
                ])?;

                insert_item.execute(params![
                    kind.as_str(),
                    scope_key,
                    start_pos,
                    video.id,
                    fetched_at,
                ])?;
                start_pos += 1;
            }
        }

        let cont_key = format!("cont:{}:{scope_key}", kind.as_str());
        if let Some(token) = continuation {
            tx.execute(
                "INSERT INTO meta (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
                params![cont_key, token],
            )?;
        } else {
            tx.execute("DELETE FROM meta WHERE key = ?1;", params![cont_key])?;
        }

        let fetched_key = format!("fetched:{}:{scope_key}", kind.as_str());
        tx.execute(
            "INSERT INTO meta (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
            params![fetched_key, fetched_at.to_string()],
        )?;

        tx.commit()?;
        Ok(())
    }

    /// Loads cached feed items merged with local `watch_progress` percentages.
    pub fn load_feed_page(
        &self,
        kind: FeedKind,
        scope_key: &str,
        limit: usize,
    ) -> Result<(Vec<VideoSummary>, Option<String>, Option<i64>)> {
        let conn = self.conn.lock().expect("database mutex poisoned");

        let mut stmt = conn.prepare_cached(
            "SELECT
                v.id, v.channel_id, v.channel_title, v.channel_avatar_url, v.title,
                v.thumbnail_url, v.duration_seconds, v.duration_text, v.view_count_text,
                v.published_text, v.is_live, v.is_short,
                COALESCE(wp.percent, v.percent_watched) AS merged_percent,
                v.updated_at
             FROM feed_items fi
             INNER JOIN videos v ON v.id = fi.video_id
             LEFT JOIN watch_progress wp ON wp.video_id = v.id
             WHERE fi.feed_kind = ?1 AND fi.scope_key = ?2
             ORDER BY fi.position ASC
             LIMIT ?3;",
        )?;

        let rows = stmt.query_map(params![kind.as_str(), scope_key, limit as i64], |row| {
            Ok(VideoSummary {
                id: row.get(0)?,
                channel_id: row.get(1)?,
                channel_title: row.get(2)?,
                channel_avatar_url: row.get(3)?,
                title: row.get(4)?,
                thumbnail_url: row.get(5)?,
                duration_seconds: row.get::<_, Option<i64>>(6)?.map(|d| d.max(0) as u64),
                duration_text: row.get(7)?,
                view_count_text: row.get(8)?,
                published_text: row.get(9)?,
                is_live: row.get::<_, i64>(10)? != 0,
                is_short: row.get::<_, i64>(11)? != 0,
                percent_watched: row.get::<_, i64>(12)?.clamp(0, 100) as u8,
                updated_at: row.get(13)?,
            })
        })?;

        let mut videos = Vec::new();
        for row in rows {
            videos.push(row?);
        }

        let cont_key = format!("cont:{}:{scope_key}", kind.as_str());
        let continuation: Option<String> = conn
            .query_row("SELECT value FROM meta WHERE key = ?1;", params![cont_key], |r| r.get(0))
            .optional()?;

        let fetched_key = format!("fetched:{}:{scope_key}", kind.as_str());
        let fetched_at: Option<i64> = conn
            .query_row("SELECT value FROM meta WHERE key = ?1;", params![fetched_key], |r| {
                r.get::<_, String>(0)
            })
            .optional()?
            .and_then(|s| s.parse::<i64>().ok());

        Ok((videos, continuation, fetched_at))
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

    pub fn remove_watch_progress(&self, video_id: &str) -> Result<()> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.execute(
            "DELETE FROM watch_progress WHERE video_id = ?1;",
            params![video_id],
        )?;
        conn.execute(
            "UPDATE videos SET percent_watched = 0 WHERE id = ?1;",
            params![video_id],
        )?;
        Ok(())
    }

    pub fn list_recent_watch_history(&self, limit: usize) -> Result<Vec<VideoSummary>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let mut stmt = conn.prepare_cached(
            "SELECT
                v.id, COALESCE(v.channel_id, wp.channel_id), v.channel_title,
                v.channel_avatar_url, v.title, v.thumbnail_url,
                COALESCE(v.duration_seconds, wp.duration_seconds), v.duration_text,
                v.view_count_text, v.published_text, v.is_live, v.is_short,
                wp.percent, wp.last_watched_at
             FROM watch_progress wp
             INNER JOIN videos v ON v.id = wp.video_id
             ORDER BY wp.last_watched_at DESC
             LIMIT ?1;",
        )?;

        let rows = stmt.query_map(params![limit as i64], |row| {
            Ok(VideoSummary {
                id: row.get(0)?,
                channel_id: row.get(1)?,
                channel_title: row.get(2)?,
                channel_avatar_url: row.get(3)?,
                title: row.get(4)?,
                thumbnail_url: row.get(5)?,
                duration_seconds: row.get::<_, Option<i64>>(6)?.map(|d| d.max(0) as u64),
                duration_text: row.get(7)?,
                view_count_text: row.get(8)?,
                published_text: row.get(9)?,
                is_live: row.get::<_, i64>(10)? != 0,
                is_short: row.get::<_, i64>(11)? != 0,
                percent_watched: row.get::<_, i64>(12)?.clamp(0, 100) as u8,
                updated_at: row.get(13)?,
            })
        })?;

        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn save_subscribed_channels(&self, channels: &[Channel]) -> Result<()> {
        let mut conn = self.conn.lock().expect("database mutex poisoned");
        let tx = conn.transaction()?;
        {
            let mut stmt = tx.prepare_cached(
                "INSERT INTO channels (
                    id, title, handle, avatar_url, banner_url, subscriber_count_text,
                    is_subscribed, has_new_content, is_live, updated_at
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
                 ON CONFLICT(id) DO UPDATE SET
                    title = excluded.title,
                    handle = COALESCE(excluded.handle, channels.handle),
                    avatar_url = COALESCE(excluded.avatar_url, channels.avatar_url),
                    banner_url = COALESCE(excluded.banner_url, channels.banner_url),
                    subscriber_count_text = COALESCE(excluded.subscriber_count_text, channels.subscriber_count_text),
                    is_subscribed = excluded.is_subscribed,
                    has_new_content = excluded.has_new_content,
                    is_live = excluded.is_live,
                    updated_at = excluded.updated_at;",
            )?;
            for ch in channels {
                stmt.execute(params![
                    ch.id,
                    ch.title,
                    ch.handle,
                    ch.avatar_url,
                    ch.banner_url,
                    ch.subscriber_count_text,
                    ch.is_subscribed as i64,
                    ch.has_new_content as i64,
                    ch.is_live as i64,
                    ch.updated_at,
                ])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn load_subscribed_channels(&self) -> Result<Vec<Channel>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let mut stmt = conn.prepare_cached(
            "SELECT id, title, handle, avatar_url, banner_url, subscriber_count_text,
                    is_subscribed, has_new_content, is_live, updated_at
             FROM channels
             WHERE is_subscribed = 1
             ORDER BY is_live DESC, has_new_content DESC, title COLLATE NOCASE ASC;",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(Channel {
                id: row.get(0)?,
                title: row.get(1)?,
                handle: row.get(2)?,
                avatar_url: row.get(3)?,
                banner_url: row.get(4)?,
                subscriber_count_text: row.get(5)?,
                is_subscribed: row.get::<_, i64>(6)? != 0,
                has_new_content: row.get::<_, i64>(7)? != 0,
                is_live: row.get::<_, i64>(8)? != 0,
                updated_at: row.get(9)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn set_meta(&self, key: &str, value: &str) -> Result<()> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.execute(
            "INSERT INTO meta (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
            params![key, value],
        )?;
        Ok(())
    }

    pub fn get_meta(&self, key: &str) -> Result<Option<String>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.query_row("SELECT value FROM meta WHERE key = ?1;", params![key], |r| r.get(0))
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

    #[test]
    fn saves_loads_and_merges_watch_progress_in_feed() {
        let db = Database::open_in_memory().expect("open in-memory db");
        let v1 = VideoSummary {
            id: "vid1".into(),
            channel_id: Some("UC1".into()),
            channel_title: Some("Chan 1".into()),
            channel_avatar_url: None,
            title: "First Video".into(),
            thumbnail_url: Some("https://i.ytimg.com/1.jpg".into()),
            duration_seconds: Some(300),
            duration_text: Some("5:00".into()),
            view_count_text: Some("10K views".into()),
            published_text: Some("1 day ago".into()),
            is_live: false,
            is_short: false,
            percent_watched: 10,
            updated_at: 100,
        };
        let v2 = VideoSummary {
            id: "vid2".into(),
            title: "Second Video".into(),
            percent_watched: 0,
            ..v1.clone()
        };

        db.save_feed_page(FeedKind::Home, "", &[v1], Some("CONT1"), 100, false)
            .expect("save page 1");
        db.save_feed_page(FeedKind::Home, "", &[v2], None, 101, true)
            .expect("append page 2");

        // Local watch_progress overrides older percent_watched from feed.
        db.upsert_watch_progress(&WatchProgress {
            video_id: "vid1".into(),
            channel_id: Some("UC1".into()),
            watched_seconds: 240,
            duration_seconds: 300,
            percent: 80,
            is_watched: false,
            last_watched_at: 200,
            synced_to_google: false,
        })
        .expect("save local progress");

        let (loaded, cont, fetched_at) = db
            .load_feed_page(FeedKind::Home, "", 50)
            .expect("load feed");
        assert_eq!(loaded.len(), 2);
        assert_eq!(loaded[0].id, "vid1");
        assert_eq!(loaded[0].percent_watched, 80);
        assert_eq!(loaded[1].id, "vid2");
        assert!(cont.is_none());
        assert_eq!(fetched_at, Some(101));
    }
}
