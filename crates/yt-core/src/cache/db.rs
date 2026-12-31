use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tracing::info;

use crate::bandwidth::HourlyBandwidthBucket;
use crate::error::Result;
use crate::models::{Account, Channel, FeedKind, VideoSummary, WatchProgress};

pub const CURRENT_SCHEMA_VERSION: u32 = 9;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CachedVideoEntry {
    pub video_id: String,
    pub title: String,
    pub channel_id: Option<String>,
    pub channel_title: Option<String>,
    pub thumbnail_url: Option<String>,
    pub duration_seconds: Option<u64>,
    pub duration_text: Option<String>,
    pub view_count_text: Option<String>,
    pub published_text: Option<String>,
    pub file_path: String,
    pub mime_type: String,
    pub quality_label: Option<String>,
    pub file_size_bytes: u64,
    pub status: String,
    pub progress_percent: u8,
    pub ai_selected: bool,
    pub ai_reason: Option<String>,
    pub error_message: Option<String>,
    pub created_at: i64,
    pub completed_at: Option<i64>,
    pub last_accessed_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MutedTopic {
    pub topic: String,
    pub source_video_id: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlaggedAiChannel {
    pub channel_id: String,
    pub title: String,
    pub reported_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CachedAiStatus {
    pub is_ai_generated: bool,
    pub ai_score: u8,
    pub ai_reasons: Option<String>,
    pub user_ai_report: i8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TopChannelStat {
    pub channel_id: String,
    pub title: String,
    pub avatar_url: Option<String>,
    pub videos_watched: u64,
    pub watched_seconds: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyWatchBucket {
    pub date_label: String,
    pub videos: u64,
    pub watched_seconds: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserStats {
    pub total_watched_seconds: u64,
    pub videos_completed: u64,
    pub videos_in_progress: u64,
    pub avg_completion_percent: u8,
    pub total_cached_videos: u64,
    pub ai_flagged_videos: u64,
    pub subscribed_channels: u64,
    pub live_channels: u64,
    pub channels_with_new: u64,
    pub app_launches: u64,
    pub videos_opened: u64,
    pub db_size_bytes: u64,
    pub top_channels: Vec<TopChannelStat>,
    pub last_7_days: Vec<DailyWatchBucket>,
}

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
            "INSERT INTO accounts (id, display_name, handle, avatar_url, is_premium, is_local, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET
                display_name = excluded.display_name,
                handle = excluded.handle,
                avatar_url = excluded.avatar_url,
                is_premium = excluded.is_premium,
                is_local = excluded.is_local,
                updated_at = excluded.updated_at;",
            params![
                account.id,
                account.display_name,
                account.handle,
                account.avatar_url,
                account.is_premium as i64,
                account.is_local as i64,
                account.updated_at,
            ],
        )?;
        Ok(())
    }

    pub fn create_local_account(
        &self,
        display_name: &str,
        handle: Option<&str>,
        avatar_url: Option<&str>,
    ) -> Result<Account> {
        let name = display_name.trim();
        let slug: String = name
            .to_lowercase()
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
            .collect::<String>()
            .split('-')
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join("-");
        let slug = if slug.is_empty() {
            "user".to_string()
        } else {
            slug.chars().take(24).collect()
        };
        let now_dt = chrono::Utc::now();
        let now = now_dt.timestamp();
        let nonce = now_dt.timestamp_millis();
        let id = format!("local-{slug}-{nonce}");

        let normalized_handle = handle
            .map(|h| h.trim())
            .filter(|h| !h.is_empty())
            .map(|h| {
                if h.starts_with('@') {
                    h.to_string()
                } else {
                    format!("@{h}")
                }
            })
            .or_else(|| Some(format!("@{slug}")));

        let normalized_avatar = avatar_url
            .map(|a| a.trim())
            .filter(|a| !a.is_empty())
            .map(|a| a.to_string());

        let account = Account {
            id: id.clone(),
            display_name: name.to_string(),
            handle: normalized_handle,
            avatar_url: normalized_avatar,
            is_premium: false,
            is_local: true,
            updated_at: now,
        };
        self.upsert_account(&account)?;
        self.set_active_account_id(Some(&id))?;
        Ok(account)
    }

    pub fn get_active_account(&self) -> Result<Option<Account>> {
        let active_id = self.get_meta("active_account_id")?;
        if let Some(id) = active_id {
            if let Some(acc) = self.get_account_by_id(&id)? {
                return Ok(Some(acc));
            }
        }
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.query_row(
            "SELECT id, display_name, handle, avatar_url, is_premium, is_local, updated_at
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
                    is_local: row.get::<_, i64>(5)? != 0,
                    updated_at: row.get(6)?,
                })
            },
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn active_account_scope(&self) -> String {
        let conn = self.conn.lock().expect("database mutex poisoned");
        active_account_scope_conn(&conn)
    }

    pub fn is_active_account_local(&self) -> bool {
        self.get_active_account()
            .ok()
            .flatten()
            .map(|a| a.is_local)
            .unwrap_or(false)
    }

    pub fn set_active_account_id(&self, id: Option<&str>) -> Result<()> {
        match id {
            Some(v) => self.set_meta("active_account_id", v),
            None => {
                let conn = self.conn.lock().expect("database mutex poisoned");
                conn.execute("DELETE FROM meta WHERE key = 'active_account_id';", [])?;
                Ok(())
            }
        }
    }

    pub fn list_accounts(&self) -> Result<Vec<Account>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let mut stmt = conn.prepare_cached(
            "SELECT id, display_name, handle, avatar_url, is_premium, is_local, updated_at
             FROM accounts
             ORDER BY updated_at DESC;",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(Account {
                id: row.get(0)?,
                display_name: row.get(1)?,
                handle: row.get(2)?,
                avatar_url: row.get(3)?,
                is_premium: row.get::<_, i64>(4)? != 0,
                is_local: row.get::<_, i64>(5)? != 0,
                updated_at: row.get(6)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn get_account_by_id(&self, id: &str) -> Result<Option<Account>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.query_row(
            "SELECT id, display_name, handle, avatar_url, is_premium, is_local, updated_at
             FROM accounts
             WHERE id = ?1;",
            params![id],
            |row| {
                Ok(Account {
                    id: row.get(0)?,
                    display_name: row.get(1)?,
                    handle: row.get(2)?,
                    avatar_url: row.get(3)?,
                    is_premium: row.get::<_, i64>(4)? != 0,
                    is_local: row.get::<_, i64>(5)? != 0,
                    updated_at: row.get(6)?,
                })
            },
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn delete_account(&self, id: &str) -> Result<()> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.execute("DELETE FROM local_subscriptions WHERE account_id = ?1;", params![id])?;
        conn.execute("DELETE FROM local_ratings WHERE account_id = ?1;", params![id])?;
        conn.execute("DELETE FROM watch_progress WHERE account_id = ?1;", params![id])?;
        conn.execute("DELETE FROM want_to_watch WHERE account_id = ?1;", params![id])?;
        conn.execute("DELETE FROM accounts WHERE id = ?1;", params![id])?;
        Ok(())
    }

    /// Clears active feed/channel caches when switching accounts while preserving saved accounts,
    /// per-account Want to Watch tags, local subscriptions, ratings, watch progress, muted topics,
    /// AI flags, and bandwidth telemetry.
    pub fn clear_active_feed_cache(&self) -> Result<()> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.execute_batch(
            "
            DELETE FROM feed_items;
            DELETE FROM channels;
            UPDATE videos SET percent_watched = 0;
            DELETE FROM meta WHERE key LIKE 'cont:%' OR key LIKE 'fetched:%';
            ",
        )?;
        Ok(())
    }

    pub fn add_bandwidth_delta(
        &self,
        hour_bucket: i64,
        egress: u64,
        ingress: u64,
        upstream_rx: u64,
        upstream_tx: u64,
        requests: u64,
    ) -> Result<()> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.execute(
            "INSERT INTO bandwidth_hourly (
                hour_bucket, egress_bytes, ingress_bytes, upstream_rx_bytes, upstream_tx_bytes, requests
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(hour_bucket) DO UPDATE SET
                egress_bytes = bandwidth_hourly.egress_bytes + excluded.egress_bytes,
                ingress_bytes = bandwidth_hourly.ingress_bytes + excluded.ingress_bytes,
                upstream_rx_bytes = bandwidth_hourly.upstream_rx_bytes + excluded.upstream_rx_bytes,
                upstream_tx_bytes = bandwidth_hourly.upstream_tx_bytes + excluded.upstream_tx_bytes,
                requests = bandwidth_hourly.requests + excluded.requests;",
            params![
                hour_bucket,
                egress as i64,
                ingress as i64,
                upstream_rx as i64,
                upstream_tx as i64,
                requests as i64,
            ],
        )?;
        Ok(())
    }

    pub fn query_bandwidth_totals(&self, since_hour: Option<i64>) -> Result<(u64, u64, u64, u64, u64)> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let row: (i64, i64, i64, i64, i64) = match since_hour {
            Some(since) => conn.query_row(
                "SELECT
                    COALESCE(SUM(egress_bytes), 0),
                    COALESCE(SUM(ingress_bytes), 0),
                    COALESCE(SUM(upstream_rx_bytes), 0),
                    COALESCE(SUM(upstream_tx_bytes), 0),
                    COALESCE(SUM(requests), 0)
                 FROM bandwidth_hourly
                 WHERE hour_bucket >= ?1;",
                params![since],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )?,
            None => conn.query_row(
                "SELECT
                    COALESCE(SUM(egress_bytes), 0),
                    COALESCE(SUM(ingress_bytes), 0),
                    COALESCE(SUM(upstream_rx_bytes), 0),
                    COALESCE(SUM(upstream_tx_bytes), 0),
                    COALESCE(SUM(requests), 0)
                 FROM bandwidth_hourly;",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )?,
        };
        Ok((
            row.0.max(0) as u64,
            row.1.max(0) as u64,
            row.2.max(0) as u64,
            row.3.max(0) as u64,
            row.4.max(0) as u64,
        ))
    }

    pub fn query_bandwidth_hourly(&self, hours: usize) -> Result<Vec<HourlyBandwidthBucket>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let mut stmt = conn.prepare_cached(
            "SELECT hour_bucket, egress_bytes, ingress_bytes, upstream_rx_bytes, upstream_tx_bytes, requests
             FROM bandwidth_hourly
             ORDER BY hour_bucket DESC
             LIMIT ?1;",
        )?;
        let rows = stmt.query_map(params![hours as i64], |r| {
            let bucket: i64 = r.get(0)?;
            let label = chrono::DateTime::from_timestamp(bucket * 3600, 0)
                .map(|dt| dt.format("%H:00").to_string())
                .unwrap_or_else(|| "00:00".to_string());
            Ok(HourlyBandwidthBucket {
                hour_bucket: bucket,
                hour_label: label,
                egress_bytes: r.get::<_, i64>(1)?.max(0) as u64,
                ingress_bytes: r.get::<_, i64>(2)?.max(0) as u64,
                upstream_rx_bytes: r.get::<_, i64>(3)?.max(0) as u64,
                upstream_tx_bytes: r.get::<_, i64>(4)?.max(0) as u64,
                requests: r.get::<_, i64>(5)?.max(0) as u64,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        out.reverse();
        Ok(out)
    }

    pub fn clear_bandwidth_history(&self) -> Result<()> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.execute("DELETE FROM bandwidth_hourly;", [])?;
        Ok(())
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
            DELETE FROM want_to_watch;
            DELETE FROM local_subscriptions;
            DELETE FROM local_ratings;
            DELETE FROM accounts;
            DELETE FROM meta WHERE key LIKE 'cont:%' OR key LIKE 'fetched:%' OR key = 'active_account_id';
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
                    published_text, is_live, is_short, percent_watched, is_ai_generated, updated_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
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
                    is_ai_generated = MAX(videos.is_ai_generated, excluded.is_ai_generated),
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
                    video.is_ai_generated as i64,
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

        let account_id = active_account_scope_conn(&conn);
        let mut stmt = conn.prepare_cached(
            "SELECT
                v.id, v.channel_id, v.channel_title, v.channel_avatar_url, v.title,
                v.thumbnail_url, v.duration_seconds, v.duration_text, v.view_count_text,
                v.published_text, v.is_live, v.is_short,
                COALESCE(wp.percent, v.percent_watched) AS merged_percent,
                v.is_ai_generated, v.ai_score, v.ai_reasons, v.user_ai_report,
                v.updated_at
             FROM feed_items fi
             INNER JOIN videos v ON v.id = fi.video_id
             LEFT JOIN watch_progress wp ON wp.video_id = v.id AND wp.account_id = ?4
             WHERE fi.feed_kind = ?1 AND fi.scope_key = ?2
             ORDER BY fi.position ASC
             LIMIT ?3;",
        )?;

        let rows = stmt.query_map(params![kind.as_str(), scope_key, limit as i64, account_id], |row| {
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
                is_ai_generated: row.get::<_, i64>(13)? != 0,
                ai_score: row.get::<_, i64>(14)?.clamp(0, 100) as u8,
                ai_reasons: row.get(15)?,
                user_ai_report: row.get::<_, i64>(16)?.clamp(-1, 1) as i8,
                updated_at: row.get(17)?,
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
        let account_id = active_account_scope_conn(&conn);
        conn.execute(
            "INSERT INTO watch_progress (
                account_id, video_id, channel_id, watched_seconds, duration_seconds,
                percent, is_watched, last_watched_at, synced_to_google
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
            ON CONFLICT(account_id, video_id) DO UPDATE SET
                channel_id = COALESCE(excluded.channel_id, watch_progress.channel_id),
                watched_seconds = excluded.watched_seconds,
                duration_seconds = excluded.duration_seconds,
                percent = excluded.percent,
                is_watched = excluded.is_watched,
                last_watched_at = excluded.last_watched_at,
                synced_to_google = excluded.synced_to_google;",
            params![
                account_id,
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
        let account_id = active_account_scope_conn(&conn);
        conn.query_row(
            "SELECT video_id, channel_id, watched_seconds, duration_seconds,
                    percent, is_watched, last_watched_at, synced_to_google
             FROM watch_progress WHERE account_id = ?1 AND video_id = ?2;",
            params![account_id, video_id],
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
        let account_id = active_account_scope_conn(&conn);
        conn.execute(
            "DELETE FROM watch_progress WHERE account_id = ?1 AND video_id = ?2;",
            params![account_id, video_id],
        )?;
        conn.execute(
            "UPDATE videos SET percent_watched = 0 WHERE id = ?1;",
            params![video_id],
        )?;
        Ok(())
    }

    pub fn list_recent_watch_history(&self, limit: usize) -> Result<Vec<VideoSummary>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let account_id = active_account_scope_conn(&conn);
        let mut stmt = conn.prepare_cached(
            "SELECT
                v.id, COALESCE(v.channel_id, wp.channel_id), v.channel_title,
                v.channel_avatar_url, v.title, v.thumbnail_url,
                COALESCE(v.duration_seconds, wp.duration_seconds), v.duration_text,
                v.view_count_text, v.published_text, v.is_live, v.is_short,
                wp.percent, v.is_ai_generated, v.ai_score, v.ai_reasons, v.user_ai_report, wp.last_watched_at
             FROM watch_progress wp
             INNER JOIN videos v ON v.id = wp.video_id
             WHERE wp.account_id = ?1
             ORDER BY wp.last_watched_at DESC
             LIMIT ?2;",
        )?;

        let rows = stmt.query_map(params![account_id, limit as i64], |row| {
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
                is_ai_generated: row.get::<_, i64>(13)? != 0,
                ai_score: row.get::<_, i64>(14)?.clamp(0, 100) as u8,
                ai_reasons: row.get(15)?,
                user_ai_report: row.get::<_, i64>(16)?.clamp(-1, 1) as i8,
                updated_at: row.get(17)?,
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
                    title = CASE
                        WHEN TRIM(excluded.title) = ''
                          OR LOWER(TRIM(excluded.title)) = 'channel'
                          OR LOWER(TRIM(excluded.title)) = 'unknown channel'
                          OR excluded.title = excluded.id
                        THEN CASE
                            WHEN TRIM(channels.title) != ''
                              AND LOWER(TRIM(channels.title)) != 'channel'
                              AND channels.title != channels.id
                            THEN channels.title
                            ELSE excluded.title
                        END
                        ELSE excluded.title
                    END,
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

    pub fn save_local_subscription(&self, account_id: &str, channel: &Channel) -> Result<()> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.execute(
            "INSERT INTO local_subscriptions (
                account_id, channel_id, title, handle, avatar_url, banner_url,
                subscriber_count_text, has_new_content, is_live, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT(account_id, channel_id) DO UPDATE SET
                title = CASE
                    WHEN TRIM(excluded.title) = ''
                      OR LOWER(TRIM(excluded.title)) = 'channel'
                      OR LOWER(TRIM(excluded.title)) = 'unknown channel'
                      OR excluded.title = excluded.channel_id
                    THEN CASE
                        WHEN TRIM(local_subscriptions.title) != ''
                          AND LOWER(TRIM(local_subscriptions.title)) != 'channel'
                          AND local_subscriptions.title != local_subscriptions.channel_id
                        THEN local_subscriptions.title
                        ELSE excluded.title
                    END
                    ELSE excluded.title
                END,
                handle = COALESCE(excluded.handle, local_subscriptions.handle),
                avatar_url = COALESCE(excluded.avatar_url, local_subscriptions.avatar_url),
                banner_url = COALESCE(excluded.banner_url, local_subscriptions.banner_url),
                subscriber_count_text = COALESCE(excluded.subscriber_count_text, local_subscriptions.subscriber_count_text),
                has_new_content = excluded.has_new_content,
                is_live = excluded.is_live,
                updated_at = excluded.updated_at;",
            params![
                account_id,
                channel.id,
                channel.title,
                channel.handle,
                channel.avatar_url,
                channel.banner_url,
                channel.subscriber_count_text,
                channel.has_new_content as i64,
                channel.is_live as i64,
                channel.updated_at,
            ],
        )?;
        Ok(())
    }

    pub fn remove_local_subscription(&self, account_id: &str, channel_id: &str) -> Result<()> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.execute(
            "DELETE FROM local_subscriptions WHERE account_id = ?1 AND channel_id = ?2;",
            params![account_id, channel_id],
        )?;
        Ok(())
    }

    pub fn load_local_subscriptions(&self, account_id: &str) -> Result<Vec<Channel>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let mut stmt = conn.prepare_cached(
            "SELECT channel_id, title, handle, avatar_url, banner_url, subscriber_count_text,
                    has_new_content, is_live, updated_at
             FROM local_subscriptions
             WHERE account_id = ?1
             ORDER BY is_live DESC, has_new_content DESC, title COLLATE NOCASE ASC;",
        )?;
        let rows = stmt.query_map(params![account_id], |row| {
            Ok(Channel {
                id: row.get(0)?,
                title: row.get(1)?,
                handle: row.get(2)?,
                avatar_url: row.get(3)?,
                banner_url: row.get(4)?,
                subscriber_count_text: row.get(5)?,
                is_subscribed: true,
                has_new_content: row.get::<_, i64>(6)? != 0,
                is_live: row.get::<_, i64>(7)? != 0,
                updated_at: row.get(8)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn is_local_subscribed(&self, account_id: &str, channel_id: &str) -> Result<bool> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM local_subscriptions WHERE account_id = ?1 AND channel_id = ?2;",
            params![account_id, channel_id],
            |r| r.get(0),
        )?;
        Ok(count > 0)
    }

    pub fn get_cached_channel(&self, channel_id: &str) -> Result<Option<Channel>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let from_local = conn
            .query_row(
                "SELECT channel_id, title, handle, avatar_url, banner_url, subscriber_count_text,
                        has_new_content, is_live, updated_at
                 FROM local_subscriptions
                 WHERE channel_id = ?1
                 ORDER BY updated_at DESC
                 LIMIT 1;",
                params![channel_id],
                |row| {
                    Ok(Channel {
                        id: row.get(0)?,
                        title: row.get(1)?,
                        handle: row.get(2)?,
                        avatar_url: row.get(3)?,
                        banner_url: row.get(4)?,
                        subscriber_count_text: row.get(5)?,
                        is_subscribed: true,
                        has_new_content: row.get::<_, i64>(6)? != 0,
                        is_live: row.get::<_, i64>(7)? != 0,
                        updated_at: row.get(8)?,
                    })
                },
            )
            .optional()?;
        if from_local.is_some() {
            return Ok(from_local);
        }
        conn.query_row(
            "SELECT id, title, handle, avatar_url, banner_url, subscriber_count_text,
                    is_subscribed, has_new_content, is_live, updated_at
             FROM channels
             WHERE id = ?1;",
            params![channel_id],
            |row| {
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
            },
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn set_local_rating(&self, account_id: &str, video_id: &str, rating: &str) -> Result<()> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let upper = rating.trim().to_uppercase();
        if upper == "LIKE" || upper == "DISLIKE" {
            let now = chrono::Utc::now().timestamp();
            conn.execute(
                "INSERT INTO local_ratings (account_id, video_id, rating, updated_at)
                 VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(account_id, video_id) DO UPDATE SET
                    rating = excluded.rating,
                    updated_at = excluded.updated_at;",
                params![account_id, video_id, upper, now],
            )?;
        } else {
            conn.execute(
                "DELETE FROM local_ratings WHERE account_id = ?1 AND video_id = ?2;",
                params![account_id, video_id],
            )?;
        }
        Ok(())
    }

    pub fn get_local_rating(&self, account_id: &str, video_id: &str) -> Result<Option<String>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.query_row(
            "SELECT rating FROM local_ratings WHERE account_id = ?1 AND video_id = ?2;",
            params![account_id, video_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn list_local_liked_videos(&self, account_id: &str, limit: usize) -> Result<Vec<VideoSummary>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let mut stmt = conn.prepare_cached(
            "SELECT
                v.id, v.channel_id, v.channel_title, v.channel_avatar_url, v.title,
                v.thumbnail_url, v.duration_seconds, v.duration_text, v.view_count_text,
                v.published_text, v.is_live, v.is_short,
                COALESCE(wp.percent, v.percent_watched) AS merged_percent,
                v.is_ai_generated, v.ai_score, v.ai_reasons, v.user_ai_report,
                lr.updated_at
             FROM local_ratings lr
             INNER JOIN videos v ON v.id = lr.video_id
             LEFT JOIN watch_progress wp ON wp.video_id = v.id AND wp.account_id = ?1
             WHERE lr.account_id = ?1 AND lr.rating = 'LIKE'
             ORDER BY lr.updated_at DESC
             LIMIT ?2;",
        )?;
        let rows = stmt.query_map(params![account_id, limit as i64], |row| {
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
                is_ai_generated: row.get::<_, i64>(13)? != 0,
                ai_score: row.get::<_, i64>(14)?.clamp(0, 100) as u8,
                ai_reasons: row.get(15)?,
                user_ai_report: row.get::<_, i64>(16)?.clamp(-1, 1) as i8,
                updated_at: row.get(17)?,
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

    pub fn increment_counter(&self, key: &str) -> Result<u64> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let current: u64 = conn
            .query_row("SELECT value FROM meta WHERE key = ?1;", params![key], |r| {
                r.get::<_, String>(0)
            })
            .optional()?
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(0);
        let next = current + 1;
        conn.execute(
            "INSERT INTO meta (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
            params![key, next.to_string()],
        )?;
        Ok(next)
    }

    pub fn upsert_video_metadata(&self, video: &VideoSummary) -> Result<()> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.execute(
            "INSERT INTO videos (
                id, channel_id, channel_title, channel_avatar_url, title,
                thumbnail_url, duration_seconds, duration_text, view_count_text,
                published_text, is_live, is_short, percent_watched, is_ai_generated, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
             ON CONFLICT(id) DO UPDATE SET
                channel_id = COALESCE(excluded.channel_id, videos.channel_id),
                channel_title = COALESCE(excluded.channel_title, videos.channel_title),
                channel_avatar_url = COALESCE(excluded.channel_avatar_url, videos.channel_avatar_url),
                title = CASE WHEN excluded.title != '' THEN excluded.title ELSE videos.title END,
                thumbnail_url = COALESCE(excluded.thumbnail_url, videos.thumbnail_url),
                duration_seconds = COALESCE(excluded.duration_seconds, videos.duration_seconds),
                duration_text = COALESCE(excluded.duration_text, videos.duration_text),
                view_count_text = COALESCE(excluded.view_count_text, videos.view_count_text),
                published_text = COALESCE(excluded.published_text, videos.published_text),
                percent_watched = MAX(videos.percent_watched, excluded.percent_watched),
                updated_at = excluded.updated_at;",
            params![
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
                video.is_ai_generated as i64,
                video.updated_at,
            ],
        )?;
        Ok(())
    }

    pub fn mark_video_ai_generated(&self, video_id: &str) -> Result<()> {
        self.set_video_ai_eval(video_id, true, 100, Some("YouTube 'Made with AI' disclosure"), 0)
    }

    pub fn set_video_ai_status(&self, video_id: &str, is_ai: bool) -> Result<()> {
        self.set_video_ai_eval(video_id, is_ai, if is_ai { 100 } else { 0 }, None, 0)
    }

    pub fn set_video_ai_eval(
        &self,
        video_id: &str,
        is_ai: bool,
        score: u8,
        reasons: Option<&str>,
        user_override: i8,
    ) -> Result<()> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let updated = conn.execute(
            "UPDATE videos
             SET is_ai_generated = ?1,
                 ai_score = ?2,
                 ai_reasons = ?3,
                 user_ai_report = CASE WHEN ?4 != 0 THEN ?4 ELSE user_ai_report END,
                 ai_checked = 1
             WHERE id = ?5;",
            params![is_ai as i64, score as i64, reasons, user_override as i64, video_id],
        )?;
        if updated == 0 {
            let now = chrono::Utc::now().timestamp();
            conn.execute(
                "INSERT OR IGNORE INTO videos (id, title, is_ai_generated, ai_score, ai_reasons, user_ai_report, ai_checked, updated_at)
                 VALUES (?1, '', ?2, ?3, ?4, ?5, 1, ?6);",
                params![video_id, is_ai as i64, score as i64, reasons, user_override as i64, now],
            )?;
        }
        Ok(())
    }

    pub fn get_cached_ai_statuses(
        &self,
        video_ids: &[String],
    ) -> Result<std::collections::HashMap<String, CachedAiStatus>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let mut out = std::collections::HashMap::new();
        let mut stmt = conn.prepare_cached(
            "SELECT is_ai_generated, ai_score, ai_reasons, user_ai_report
             FROM videos WHERE id = ?1 AND (ai_checked = 1 OR user_ai_report != 0);",
        )?;
        for id in video_ids {
            if let Some(status) = stmt
                .query_row(params![id], |r| {
                    Ok(CachedAiStatus {
                        is_ai_generated: r.get::<_, i64>(0)? != 0,
                        ai_score: r.get::<_, i64>(1)?.clamp(0, 100) as u8,
                        ai_reasons: r.get(2)?,
                        user_ai_report: r.get::<_, i64>(3)?.clamp(-1, 1) as i8,
                    })
                })
                .optional()?
            {
                out.insert(id.clone(), status);
            }
        }
        Ok(out)
    }

    pub fn flag_channel_ai(&self, channel_id: &str, title: &str, flagged: bool) -> Result<()> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        if flagged {
            let now = chrono::Utc::now().timestamp();
            conn.execute(
                "INSERT INTO ai_channels (channel_id, title, reported_at)
                 VALUES (?1, ?2, ?3)
                 ON CONFLICT(channel_id) DO UPDATE SET title = excluded.title, reported_at = excluded.reported_at;",
                params![channel_id, title, now],
            )?;
            conn.execute(
                "UPDATE videos SET is_ai_generated = 1, ai_score = 100, ai_reasons = 'Channel flagged as AI by you', ai_checked = 1
                 WHERE channel_id = ?1 AND user_ai_report != -1;",
                params![channel_id],
            )?;
        } else {
            conn.execute(
                "DELETE FROM ai_channels WHERE channel_id = ?1;",
                params![channel_id],
            )?;
            conn.execute(
                "UPDATE videos SET is_ai_generated = 0, ai_score = 0, ai_reasons = NULL, ai_checked = 0
                 WHERE channel_id = ?1 AND user_ai_report = 0;",
                params![channel_id],
            )?;
        }
        Ok(())
    }

    pub fn list_flagged_ai_channels(&self) -> Result<Vec<FlaggedAiChannel>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let mut stmt = conn.prepare_cached(
            "SELECT channel_id, title, reported_at FROM ai_channels ORDER BY reported_at DESC;",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(FlaggedAiChannel {
                channel_id: r.get(0)?,
                title: r.get(1)?,
                reported_at: r.get(2)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn channel_ai_reputation(&self, channel_id: &str) -> Result<(bool, u64)> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let flagged: i64 = conn.query_row(
            "SELECT COUNT(*) FROM ai_channels WHERE channel_id = ?1;",
            params![channel_id],
            |r| r.get(0),
        )?;
        let confirmed: i64 = conn.query_row(
            "SELECT COUNT(*) FROM videos WHERE channel_id = ?1 AND is_ai_generated = 1;",
            params![channel_id],
            |r| r.get(0),
        )?;
        Ok((flagged > 0, confirmed.max(0) as u64))
    }

    pub fn set_want_to_watch(&self, video: &VideoSummary, want: bool) -> Result<()> {
        if want {
            self.upsert_video_metadata(video)?;
            let conn = self.conn.lock().expect("database mutex poisoned");
            let account_id = active_account_scope_conn(&conn);
            let now = chrono::Utc::now().timestamp();
            conn.execute(
                "INSERT INTO want_to_watch (account_id, video_id, added_at)
                 VALUES (?1, ?2, ?3)
                 ON CONFLICT(account_id, video_id) DO UPDATE SET added_at = excluded.added_at;",
                params![account_id, video.id, now],
            )?;
        } else {
            let conn = self.conn.lock().expect("database mutex poisoned");
            let account_id = active_account_scope_conn(&conn);
            conn.execute(
                "DELETE FROM want_to_watch WHERE account_id = ?1 AND video_id = ?2;",
                params![account_id, video.id],
            )?;
        }
        Ok(())
    }

    pub fn list_want_to_watch_ids(&self) -> Result<Vec<String>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let account_id = active_account_scope_conn(&conn);
        let mut stmt = conn.prepare_cached(
            "SELECT video_id FROM want_to_watch WHERE account_id = ?1 ORDER BY added_at DESC;",
        )?;
        let rows = stmt.query_map(params![account_id], |r| r.get::<_, String>(0))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn list_want_to_watch(&self, limit: usize) -> Result<Vec<VideoSummary>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let account_id = active_account_scope_conn(&conn);
        let mut stmt = conn.prepare_cached(
            "SELECT
                v.id, v.channel_id, v.channel_title, v.channel_avatar_url, v.title,
                v.thumbnail_url, v.duration_seconds, v.duration_text, v.view_count_text,
                v.published_text, v.is_live, v.is_short,
                COALESCE(wp.percent, v.percent_watched) AS merged_percent,
                v.is_ai_generated, v.ai_score, v.ai_reasons, v.user_ai_report,
                wtw.added_at
             FROM want_to_watch wtw
             INNER JOIN videos v ON v.id = wtw.video_id
             LEFT JOIN watch_progress wp ON wp.video_id = v.id AND wp.account_id = ?1
             WHERE wtw.account_id = ?1
             ORDER BY wtw.added_at DESC
             LIMIT ?2;",
        )?;

        let rows = stmt.query_map(params![account_id, limit as i64], |row| {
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
                is_ai_generated: row.get::<_, i64>(13)? != 0,
                ai_score: row.get::<_, i64>(14)?.clamp(0, 100) as u8,
                ai_reasons: row.get(15)?,
                user_ai_report: row.get::<_, i64>(16)?.clamp(-1, 1) as i8,
                updated_at: row.get(17)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn add_muted_topic(&self, topic: &str, source_video_id: Option<&str>) -> Result<()> {
        let normalized = topic.trim().to_lowercase();
        if normalized.is_empty() {
            return Ok(());
        }
        let now = chrono::Utc::now().timestamp();
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.execute(
            "INSERT INTO muted_topics (topic, source_video_id, created_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(topic) DO UPDATE SET
                source_video_id = COALESCE(excluded.source_video_id, muted_topics.source_video_id),
                created_at = excluded.created_at;",
            params![normalized, source_video_id, now],
        )?;
        Ok(())
    }

    pub fn remove_muted_topic(&self, topic: &str) -> Result<()> {
        let normalized = topic.trim().to_lowercase();
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.execute(
            "DELETE FROM muted_topics WHERE topic = ?1;",
            params![normalized],
        )?;
        Ok(())
    }

    pub fn list_muted_topics(&self) -> Result<Vec<MutedTopic>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let mut stmt = conn.prepare_cached(
            "SELECT topic, source_video_id, created_at FROM muted_topics ORDER BY created_at DESC;",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(MutedTopic {
                topic: row.get(0)?,
                source_video_id: row.get(1)?,
                created_at: row.get(2)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    /// Aggregates local watch history, ratings, Want to Watch, subscriptions, muted topics,
    /// and AI flags into a unified `LocalFeedSignals` profile for ranking the Local Home feed.
    pub fn build_local_feed_signals(
        &self,
        account_id: &str,
    ) -> Result<crate::innertube::LocalFeedSignals> {
        use crate::innertube::local_rank::{add_title_keywords, trim_keyword_weights};
        use crate::innertube::LocalFeedSignals;

        let conn = self.conn.lock().expect("database mutex poisoned");
        let now = chrono::Utc::now().timestamp();
        let mut signals = LocalFeedSignals::default();

        // 1. Muted topics (lowercased).
        if let Ok(mut stmt) = conn.prepare_cached("SELECT topic FROM muted_topics;") {
            if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
                for topic in rows.flatten() {
                    let t = topic.trim().to_lowercase();
                    if !t.is_empty() {
                        signals.muted_topics.push(t);
                    }
                }
            }
        }

        // 2. Flagged AI channels.
        if let Ok(mut stmt) = conn.prepare_cached("SELECT channel_id FROM ai_channels;") {
            if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
                for cid in rows.flatten() {
                    signals.flagged_ai_channels.insert(cid);
                }
            }
        }

        // 3. AI-flagged videos (respecting explicit "Not AI" override).
        if let Ok(mut stmt) = conn.prepare_cached(
            "SELECT id FROM videos
             WHERE user_ai_report != -1 AND (is_ai_generated != 0 OR user_ai_report = 1);",
        ) {
            if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
                for vid in rows.flatten() {
                    signals.ai_flagged_video_ids.insert(vid);
                }
            }
        }

        // 4. Local subscriptions baseline affinity.
        if let Ok(mut stmt) = conn.prepare_cached(
            "SELECT channel_id FROM local_subscriptions WHERE account_id = ?1;",
        ) {
            if let Ok(rows) = stmt.query_map(params![account_id], |r| r.get::<_, String>(0)) {
                for cid in rows.flatten() {
                    signals.subscribed_channel_ids.insert(cid.clone());
                    *signals.channel_affinity.entry(cid).or_insert(0.0) += 1.0;
                }
            }
        }

        let is_suppressed_meta = |s: &LocalFeedSignals, video_id: &str, channel_id: Option<&str>, title: &str, ch_title: Option<&str>| -> bool {
            if s.disliked_video_ids.contains(video_id)
                || s.ai_flagged_video_ids.contains(video_id)
            {
                return true;
            }
            if let Some(cid) = channel_id {
                if s.flagged_ai_channels.contains(cid) {
                    return true;
                }
            }
            if !s.muted_topics.is_empty() {
                let hay = format!("{} {}", title, ch_title.unwrap_or("")).to_lowercase();
                if s.muted_topics.iter().any(|t| hay.contains(t)) {
                    return true;
                }
            }
            false
        };

        // 5. Local ratings (LIKE / DISLIKE) first so disliked videos are excluded from seeds.
        let mut liked_seeds: Vec<String> = Vec::new();
        if let Ok(mut stmt) = conn.prepare_cached(
            "SELECT lr.video_id, lr.rating, v.channel_id, v.title, v.channel_title
             FROM local_ratings lr
             LEFT JOIN videos v ON v.id = lr.video_id
             WHERE lr.account_id = ?1
             ORDER BY lr.updated_at DESC
             LIMIT 200;",
        ) {
            if let Ok(rows) = stmt.query_map(params![account_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, Option<String>>(2)?,
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, Option<String>>(4)?,
                ))
            }) {
                for row in rows.flatten() {
                    let (vid, rating, cid, title, ch_title) = row;
                    match rating.as_str() {
                        "DISLIKE" => {
                            signals.disliked_video_ids.insert(vid);
                            if let Some(c) = cid {
                                *signals.channel_affinity.entry(c).or_insert(0.0) -= 2.0;
                            }
                        }
                        "LIKE" => {
                            let t = title.as_deref().unwrap_or("");
                            if let Some(ref c) = cid {
                                *signals.channel_affinity.entry(c.clone()).or_insert(0.0) += 2.0;
                            }
                            if !is_suppressed_meta(&signals, &vid, cid.as_deref(), t, ch_title.as_deref()) {
                                add_title_keywords(&mut signals.keyword_weights, t, 2.0);
                                liked_seeds.push(vid);
                            }
                        }
                        _ => {}
                    }
                }
            }
        }

        // 6. Recent watch history (recency-decayed affinity, keywords, watch state, and top seeds).
        let mut seed_seen = std::collections::HashSet::new();
        let mut watch_seeds: Vec<String> = Vec::new();
        if let Ok(mut stmt) = conn.prepare_cached(
            "SELECT wp.video_id, COALESCE(v.channel_id, wp.channel_id), wp.percent,
                    wp.is_watched, wp.last_watched_at, v.title, v.channel_title
             FROM watch_progress wp
             LEFT JOIN videos v ON v.id = wp.video_id
             WHERE wp.account_id = ?1
             ORDER BY wp.last_watched_at DESC
             LIMIT 120;",
        ) {
            if let Ok(rows) = stmt.query_map(params![account_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, Option<String>>(1)?,
                    r.get::<_, i64>(2)?.clamp(0, 100) as u8,
                    r.get::<_, i64>(3)? != 0,
                    r.get::<_, i64>(4)?,
                    r.get::<_, Option<String>>(5)?,
                    r.get::<_, Option<String>>(6)?,
                ))
            }) {
                for row in rows.flatten() {
                    let (vid, cid, pct, is_watched, last_watched_at, title, ch_title) = row;
                    if is_watched || pct >= 85 {
                        signals.watched_video_ids.insert(vid.clone());
                    } else if pct >= 1 {
                        signals.in_progress_video_ids.insert(vid.clone(), pct);
                    }

                    let age_days = ((now - last_watched_at).max(0) as f64) / 86_400.0;
                    // Exponential recency decay with a 14-day half-life.
                    let recency = (-age_days * std::f64::consts::LN_2 / 14.0).exp();
                    let completion = (pct as f64 / 100.0).max(0.15);
                    let weight = 1.6 * recency * completion;

                    if let Some(ref c) = cid {
                        if !signals.disliked_video_ids.contains(&vid) {
                            *signals.channel_affinity.entry(c.clone()).or_insert(0.0) += weight;
                        }
                    }

                    let t = title.as_deref().unwrap_or("");
                    if pct >= 25 && !is_suppressed_meta(&signals, &vid, cid.as_deref(), t, ch_title.as_deref()) {
                        add_title_keywords(&mut signals.keyword_weights, t, weight);
                        if watch_seeds.len() < 4 && seed_seen.insert(vid.clone()) {
                            watch_seeds.push(vid);
                        }
                    }
                }
            }
        }

        // 7. Want to Watch (saved intent signal).
        let mut saved_seeds: Vec<String> = Vec::new();
        if let Ok(mut stmt) = conn.prepare_cached(
            "SELECT w.video_id, v.channel_id, v.title, v.channel_title
             FROM want_to_watch w
             LEFT JOIN videos v ON v.id = w.video_id
             WHERE w.account_id = ?1
             ORDER BY w.added_at DESC
             LIMIT 60;",
        ) {
            if let Ok(rows) = stmt.query_map(params![account_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, Option<String>>(1)?,
                    r.get::<_, Option<String>>(2)?,
                    r.get::<_, Option<String>>(3)?,
                ))
            }) {
                for row in rows.flatten() {
                    let (vid, cid, title, ch_title) = row;
                    let t = title.as_deref().unwrap_or("");
                    if let Some(ref c) = cid {
                        *signals.channel_affinity.entry(c.clone()).or_insert(0.0) += 1.2;
                    }
                    if !is_suppressed_meta(&signals, &vid, cid.as_deref(), t, ch_title.as_deref()) {
                        add_title_keywords(&mut signals.keyword_weights, t, 1.3);
                        saved_seeds.push(vid);
                    }
                }
            }
        }

        // Assemble up to 4 clean seeds: recent engaged watches -> likes -> want to watch.
        let mut final_seeds = Vec::new();
        let mut used_seeds = std::collections::HashSet::new();
        for vid in watch_seeds
            .into_iter()
            .chain(liked_seeds)
            .chain(saved_seeds)
        {
            if final_seeds.len() >= 4 {
                break;
            }
            if used_seeds.insert(vid.clone()) {
                final_seeds.push(vid);
            }
        }
        signals.seed_video_ids = final_seeds;

        trim_keyword_weights(&mut signals.keyword_weights, 80);

        Ok(signals)
    }

    pub fn clear_feed_cache(&self) -> Result<()> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.execute_batch(
            "
            DELETE FROM feed_items;
            DELETE FROM meta WHERE key LIKE 'cont:%' OR key LIKE 'fetched:%';
            ",
        )?;
        Ok(())
    }

    pub fn user_stats(&self) -> Result<UserStats> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let account_id = active_account_scope_conn(&conn);
        let is_local: bool = conn
            .query_row(
                "SELECT is_local FROM accounts WHERE id = ?1;",
                params![account_id],
                |r| r.get::<_, i64>(0),
            )
            .optional()?
            .map(|v| v != 0)
            .unwrap_or(false);

        let total_watched_seconds: i64 = conn.query_row(
            "SELECT COALESCE(SUM(watched_seconds), 0) FROM watch_progress WHERE account_id = ?1;",
            params![account_id],
            |r| r.get(0),
        )?;
        let videos_completed: i64 = conn.query_row(
            "SELECT COUNT(*) FROM watch_progress WHERE account_id = ?1 AND (is_watched = 1 OR percent >= 85);",
            params![account_id],
            |r| r.get(0),
        )?;
        let videos_in_progress: i64 = conn.query_row(
            "SELECT COUNT(*) FROM watch_progress WHERE account_id = ?1 AND percent > 0 AND percent < 85;",
            params![account_id],
            |r| r.get(0),
        )?;
        let avg_pct: f64 = conn.query_row(
            "SELECT COALESCE(AVG(percent), 0.0) FROM watch_progress WHERE account_id = ?1 AND percent > 0;",
            params![account_id],
            |r| r.get(0),
        )?;
        let total_cached_videos = count_rows(&conn, "videos")?;
        let ai_flagged_videos: i64 = conn.query_row(
            "SELECT COUNT(*) FROM videos WHERE is_ai_generated = 1;",
            [],
            |r| r.get(0),
        )?;
        let (subscribed_channels, live_channels, channels_with_new): (i64, i64, i64) = if is_local {
            (
                conn.query_row(
                    "SELECT COUNT(*) FROM local_subscriptions WHERE account_id = ?1;",
                    params![account_id],
                    |r| r.get(0),
                )?,
                conn.query_row(
                    "SELECT COUNT(*) FROM local_subscriptions WHERE account_id = ?1 AND is_live = 1;",
                    params![account_id],
                    |r| r.get(0),
                )?,
                conn.query_row(
                    "SELECT COUNT(*) FROM local_subscriptions WHERE account_id = ?1 AND has_new_content = 1;",
                    params![account_id],
                    |r| r.get(0),
                )?,
            )
        } else {
            (
                conn.query_row(
                    "SELECT COUNT(*) FROM channels WHERE is_subscribed = 1;",
                    [],
                    |r| r.get(0),
                )?,
                conn.query_row(
                    "SELECT COUNT(*) FROM channels WHERE is_subscribed = 1 AND is_live = 1;",
                    [],
                    |r| r.get(0),
                )?,
                conn.query_row(
                    "SELECT COUNT(*) FROM channels WHERE is_subscribed = 1 AND has_new_content = 1;",
                    [],
                    |r| r.get(0),
                )?,
            )
        };

        let app_launches: u64 = conn
            .query_row("SELECT value FROM meta WHERE key = 'stat:app_launches';", [], |r| {
                r.get::<_, String>(0)
            })
            .optional()?
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(1);

        let videos_opened: u64 = conn
            .query_row("SELECT value FROM meta WHERE key = 'stat:videos_opened';", [], |r| {
                r.get::<_, String>(0)
            })
            .optional()?
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(0);

        let page_count: i64 = conn.query_row("PRAGMA page_count;", [], |r| r.get(0))?;
        let page_size: i64 = conn.query_row("PRAGMA page_size;", [], |r| r.get(0))?;
        let db_size_bytes = (page_count.max(0) as u64) * (page_size.max(0) as u64);

        // Top watched channels by total watch time
        let mut top_stmt = conn.prepare_cached(
            "SELECT
                COALESCE(wp.channel_id, v.channel_id, 'unknown') AS cid,
                COALESCE(ls.title, c.title, v.channel_title, 'Unknown Channel') AS cname,
                COALESCE(ls.avatar_url, c.avatar_url, v.channel_avatar_url) AS cavatar,
                COUNT(*) AS vcount,
                COALESCE(SUM(wp.watched_seconds), 0) AS wsec
             FROM watch_progress wp
             LEFT JOIN videos v ON v.id = wp.video_id
             LEFT JOIN local_subscriptions ls ON ls.account_id = wp.account_id AND ls.channel_id = COALESCE(wp.channel_id, v.channel_id)
             LEFT JOIN channels c ON c.id = COALESCE(wp.channel_id, v.channel_id)
             WHERE wp.account_id = ?1
             GROUP BY cid
             ORDER BY wsec DESC, vcount DESC
             LIMIT 8;",
        )?;

        let top_rows = top_stmt.query_map(params![account_id], |row| {
            Ok(TopChannelStat {
                channel_id: row.get(0)?,
                title: row.get(1)?,
                avatar_url: row.get(2)?,
                videos_watched: row.get::<_, i64>(3)?.max(0) as u64,
                watched_seconds: row.get::<_, i64>(4)?.max(0) as u64,
            })
        })?;
        let mut top_channels = Vec::new();
        for r in top_rows {
            top_channels.push(r?);
        }

        // Last 7 days watch activity buckets (UTC day boundaries)
        let now = chrono::Utc::now();
        let today_start = now
            .date_naive()
            .and_hms_opt(0, 0, 0)
            .expect("valid midnight")
            .and_utc()
            .timestamp();
        let mut last_7_days = Vec::with_capacity(7);
        for offset in (0..7).rev() {
            let day_start = today_start - (offset as i64) * 86_400;
            let day_end = day_start + 86_400;
            let (videos, wsec): (i64, i64) = conn.query_row(
                "SELECT COUNT(*), COALESCE(SUM(watched_seconds), 0)
                 FROM watch_progress
                 WHERE account_id = ?1 AND last_watched_at >= ?2 AND last_watched_at < ?3;",
                params![account_id, day_start, day_end],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )?;
            let date_label = chrono::DateTime::from_timestamp(day_start, 0)
                .map(|dt| dt.format("%a").to_string())
                .unwrap_or_else(|| "Day".to_string());
            last_7_days.push(DailyWatchBucket {
                date_label,
                videos: videos.max(0) as u64,
                watched_seconds: wsec.max(0) as u64,
            });
        }

        Ok(UserStats {
            total_watched_seconds: total_watched_seconds.max(0) as u64,
            videos_completed: videos_completed.max(0) as u64,
            videos_in_progress: videos_in_progress.max(0) as u64,
            avg_completion_percent: avg_pct.round().clamp(0.0, 100.0) as u8,
            total_cached_videos,
            ai_flagged_videos: ai_flagged_videos.max(0) as u64,
            subscribed_channels: subscribed_channels.max(0) as u64,
            live_channels: live_channels.max(0) as u64,
            channels_with_new: channels_with_new.max(0) as u64,
            app_launches,
            videos_opened,
            db_size_bytes,
            top_channels,
            last_7_days,
        })
    }

    pub fn upsert_cached_video(&self, entry: &CachedVideoEntry) -> Result<()> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.execute(
            "INSERT INTO cached_videos (
                video_id, title, channel_id, channel_title, thumbnail_url,
                duration_seconds, duration_text, view_count_text, published_text,
                file_path, mime_type, quality_label, file_size_bytes,
                status, progress_percent, ai_selected, ai_reason, error_message,
                created_at, completed_at, last_accessed_at
            ) VALUES (
                ?1, ?2, ?3, ?4, ?5,
                ?6, ?7, ?8, ?9,
                ?10, ?11, ?12, ?13,
                ?14, ?15, ?16, ?17, ?18,
                ?19, ?20, ?21
            )
            ON CONFLICT(video_id) DO UPDATE SET
                title = excluded.title,
                channel_id = COALESCE(excluded.channel_id, cached_videos.channel_id),
                channel_title = COALESCE(excluded.channel_title, cached_videos.channel_title),
                thumbnail_url = COALESCE(excluded.thumbnail_url, cached_videos.thumbnail_url),
                duration_seconds = COALESCE(excluded.duration_seconds, cached_videos.duration_seconds),
                duration_text = COALESCE(excluded.duration_text, cached_videos.duration_text),
                view_count_text = COALESCE(excluded.view_count_text, cached_videos.view_count_text),
                published_text = COALESCE(excluded.published_text, cached_videos.published_text),
                file_path = excluded.file_path,
                mime_type = excluded.mime_type,
                quality_label = excluded.quality_label,
                file_size_bytes = excluded.file_size_bytes,
                status = excluded.status,
                progress_percent = excluded.progress_percent,
                ai_selected = excluded.ai_selected,
                ai_reason = COALESCE(excluded.ai_reason, cached_videos.ai_reason),
                error_message = excluded.error_message,
                completed_at = excluded.completed_at,
                last_accessed_at = excluded.last_accessed_at;",
            params![
                entry.video_id,
                entry.title,
                entry.channel_id,
                entry.channel_title,
                entry.thumbnail_url,
                entry.duration_seconds.map(|d| d as i64),
                entry.duration_text,
                entry.view_count_text,
                entry.published_text,
                entry.file_path,
                entry.mime_type,
                entry.quality_label,
                entry.file_size_bytes as i64,
                entry.status,
                entry.progress_percent as i64,
                entry.ai_selected as i64,
                entry.ai_reason,
                entry.error_message,
                entry.created_at,
                entry.completed_at,
                entry.last_accessed_at,
            ],
        )?;
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn update_cached_video_state(
        &self,
        video_id: &str,
        status: &str,
        progress_percent: u8,
        file_size_bytes: u64,
        quality_label: Option<&str>,
        error_message: Option<&str>,
        completed_at: Option<i64>,
    ) -> Result<()> {
        let now = chrono::Utc::now().timestamp();
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.execute(
            "UPDATE cached_videos
             SET status = ?2,
                 progress_percent = ?3,
                 file_size_bytes = ?4,
                 quality_label = COALESCE(?5, quality_label),
                 error_message = ?6,
                 completed_at = COALESCE(?7, completed_at),
                 last_accessed_at = ?8
             WHERE video_id = ?1;",
            params![
                video_id,
                status,
                progress_percent.min(100) as i64,
                file_size_bytes as i64,
                quality_label,
                error_message,
                completed_at,
                now,
            ],
        )?;
        Ok(())
    }

    pub fn get_cached_video(&self, video_id: &str) -> Result<Option<CachedVideoEntry>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let row = conn
            .query_row(
                "SELECT
                    video_id, title, channel_id, channel_title, thumbnail_url,
                    duration_seconds, duration_text, view_count_text, published_text,
                    file_path, mime_type, quality_label, file_size_bytes,
                    status, progress_percent, ai_selected, ai_reason, error_message,
                    created_at, completed_at, last_accessed_at
                 FROM cached_videos
                 WHERE video_id = ?1;",
                params![video_id],
                row_to_cached_video,
            )
            .optional()?;
        Ok(row)
    }

    pub fn list_cached_videos(&self) -> Result<Vec<CachedVideoEntry>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let mut stmt = conn.prepare(
            "SELECT
                video_id, title, channel_id, channel_title, thumbnail_url,
                duration_seconds, duration_text, view_count_text, published_text,
                file_path, mime_type, quality_label, file_size_bytes,
                status, progress_percent, ai_selected, ai_reason, error_message,
                created_at, completed_at, last_accessed_at
             FROM cached_videos
             ORDER BY
                CASE status
                    WHEN 'downloading' THEN 0
                    WHEN 'queued' THEN 1
                    WHEN 'ready' THEN 2
                    ELSE 3
                END,
                COALESCE(completed_at, created_at) DESC;",
        )?;
        let rows = stmt
            .query_map([], row_to_cached_video)?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn delete_cached_video(&self, video_id: &str) -> Result<Option<String>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let path: Option<String> = conn
            .query_row(
                "SELECT file_path FROM cached_videos WHERE video_id = ?1;",
                params![video_id],
                |r| r.get(0),
            )
            .optional()?;
        conn.execute("DELETE FROM cached_videos WHERE video_id = ?1;", params![video_id])?;
        Ok(path)
    }

    pub fn clear_cached_videos(&self) -> Result<Vec<String>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let paths: Vec<String> = {
            let mut stmt = conn.prepare("SELECT file_path FROM cached_videos;")?;
            let list = stmt
                .query_map([], |r| r.get::<_, String>(0))?
                .filter_map(|r| r.ok())
                .collect();
            list
        };
        conn.execute("DELETE FROM cached_videos;", [])?;
        Ok(paths)
    }

    pub fn touch_cached_video(&self, video_id: &str) -> Result<()> {
        let now = chrono::Utc::now().timestamp();
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.execute(
            "UPDATE cached_videos SET last_accessed_at = ?2 WHERE video_id = ?1;",
            params![video_id, now],
        )?;
        Ok(())
    }

    pub fn is_video_watched(&self, video_id: &str) -> Result<bool> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let account_id = active_account_scope_conn(&conn);
        let pct_wp: Option<i64> = conn
            .query_row(
                "SELECT percent FROM watch_progress WHERE account_id = ?1 AND video_id = ?2;",
                params![account_id, video_id],
                |r| r.get(0),
            )
            .optional()?;
        if pct_wp.unwrap_or(0) >= 85 {
            return Ok(true);
        }
        let pct_v: Option<i64> = conn
            .query_row(
                "SELECT percent_watched FROM videos WHERE id = ?1;",
                params![video_id],
                |r| r.get(0),
            )
            .optional()?;
        Ok(pct_v.unwrap_or(0) >= 85)
    }

    /// Selects unwatched, non-live, non-short, non-AI candidate videos not yet cached/downloading.
    pub fn list_smart_cache_candidates(
        &self,
        source_feed: &str,
        max_duration_minutes: u32,
        limit: usize,
    ) -> Result<Vec<VideoSummary>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let account_id = active_account_scope_conn(&conn);
        let max_secs: i64 = if max_duration_minutes == 0 {
            i64::MAX
        } else {
            (max_duration_minutes as i64) * 60
        };
        let lim = limit.max(1) as i64;

        let map_video = |row: &rusqlite::Row<'_>| -> rusqlite::Result<VideoSummary> {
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
                is_ai_generated: row.get::<_, i64>(13)? != 0,
                ai_score: row.get::<_, i64>(14)?.clamp(0, 100) as u8,
                ai_reasons: row.get(15)?,
                user_ai_report: row.get::<_, i64>(16)?.clamp(-1, 1) as i8,
                updated_at: row.get(17)?,
            })
        };

        let sql = match source_feed {
            "want_to_watch" => "
                SELECT DISTINCT
                    v.id, v.channel_id, v.channel_title, v.channel_avatar_url,
                    v.title, v.thumbnail_url, v.duration_seconds, v.duration_text,
                    v.view_count_text, v.published_text, v.is_live, v.is_short,
                    COALESCE(wp.percent, v.percent_watched),
                    v.is_ai_generated, v.ai_score, v.ai_reasons, v.user_ai_report, v.updated_at,
                    wtw.added_at AS sort_ts
                FROM want_to_watch wtw
                JOIN videos v ON v.id = wtw.video_id
                LEFT JOIN watch_progress wp ON wp.account_id = ?1 AND wp.video_id = v.id
                LEFT JOIN cached_videos cv ON cv.video_id = v.id AND cv.status IN ('ready', 'downloading', 'queued')
                WHERE wtw.account_id = ?1
                  AND cv.video_id IS NULL
                  AND v.is_live = 0
                  AND v.is_short = 0
                  AND v.is_ai_generated = 0
                  AND COALESCE(wp.percent, v.percent_watched) < 80
                  AND (v.duration_seconds IS NULL OR v.duration_seconds <= ?2)
                ORDER BY sort_ts DESC
                LIMIT ?3;",
            "subscriptions" => "
                SELECT DISTINCT
                    v.id, v.channel_id, v.channel_title, v.channel_avatar_url,
                    v.title, v.thumbnail_url, v.duration_seconds, v.duration_text,
                    v.view_count_text, v.published_text, v.is_live, v.is_short,
                    COALESCE(wp.percent, v.percent_watched),
                    v.is_ai_generated, v.ai_score, v.ai_reasons, v.user_ai_report, v.updated_at,
                    fi.fetched_at AS sort_ts
                FROM feed_items fi
                JOIN videos v ON v.id = fi.video_id
                LEFT JOIN watch_progress wp ON wp.account_id = ?1 AND wp.video_id = v.id
                LEFT JOIN cached_videos cv ON cv.video_id = v.id AND cv.status IN ('ready', 'downloading', 'queued')
                WHERE fi.feed_kind = 'subscriptions'
                  AND cv.video_id IS NULL
                  AND v.is_live = 0
                  AND v.is_short = 0
                  AND v.is_ai_generated = 0
                  AND COALESCE(wp.percent, v.percent_watched) < 80
                  AND (v.duration_seconds IS NULL OR v.duration_seconds <= ?2)
                ORDER BY fi.position ASC, sort_ts DESC
                LIMIT ?3;",
            "home" => "
                SELECT DISTINCT
                    v.id, v.channel_id, v.channel_title, v.channel_avatar_url,
                    v.title, v.thumbnail_url, v.duration_seconds, v.duration_text,
                    v.view_count_text, v.published_text, v.is_live, v.is_short,
                    COALESCE(wp.percent, v.percent_watched),
                    v.is_ai_generated, v.ai_score, v.ai_reasons, v.user_ai_report, v.updated_at,
                    fi.fetched_at AS sort_ts
                FROM feed_items fi
                JOIN videos v ON v.id = fi.video_id
                LEFT JOIN watch_progress wp ON wp.account_id = ?1 AND wp.video_id = v.id
                LEFT JOIN cached_videos cv ON cv.video_id = v.id AND cv.status IN ('ready', 'downloading', 'queued')
                WHERE fi.feed_kind = 'home'
                  AND cv.video_id IS NULL
                  AND v.is_live = 0
                  AND v.is_short = 0
                  AND v.is_ai_generated = 0
                  AND COALESCE(wp.percent, v.percent_watched) < 80
                  AND (v.duration_seconds IS NULL OR v.duration_seconds <= ?2)
                ORDER BY fi.position ASC, sort_ts DESC
                LIMIT ?3;",
            _ => "
                SELECT
                    v.id, v.channel_id, v.channel_title, v.channel_avatar_url,
                    v.title, v.thumbnail_url, v.duration_seconds, v.duration_text,
                    v.view_count_text, v.published_text, v.is_live, v.is_short,
                    COALESCE(wp.percent, v.percent_watched),
                    v.is_ai_generated, v.ai_score, v.ai_reasons, v.user_ai_report, v.updated_at,
                    CASE
                        WHEN EXISTS (SELECT 1 FROM want_to_watch w WHERE w.account_id = ?1 AND w.video_id = v.id) THEN 0
                        WHEN EXISTS (SELECT 1 FROM feed_items f WHERE f.feed_kind = 'subscriptions' AND f.video_id = v.id) THEN 1
                        WHEN EXISTS (SELECT 1 FROM feed_items f WHERE f.feed_kind = 'home' AND f.video_id = v.id) THEN 2
                        ELSE 3
                    END AS priority
                FROM videos v
                LEFT JOIN watch_progress wp ON wp.account_id = ?1 AND wp.video_id = v.id
                LEFT JOIN cached_videos cv ON cv.video_id = v.id AND cv.status IN ('ready', 'downloading', 'queued')
                WHERE cv.video_id IS NULL
                  AND v.is_live = 0
                  AND v.is_short = 0
                  AND v.is_ai_generated = 0
                  AND COALESCE(wp.percent, v.percent_watched) < 80
                  AND (v.duration_seconds IS NULL OR v.duration_seconds <= ?2)
                ORDER BY priority ASC, v.updated_at DESC
                LIMIT ?3;",
        };

        let mut stmt = conn.prepare(sql)?;
        let rows = stmt
            .query_map(params![account_id, max_secs, lim], map_video)?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    /// Exports all watch progress rows for the active account.
    pub fn list_all_watch_progress(&self, account_id: &str) -> Result<Vec<WatchProgress>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let mut stmt = conn.prepare(
            "SELECT video_id, channel_id, watched_seconds, duration_seconds,
                    percent, is_watched, last_watched_at, synced_to_google
             FROM watch_progress
             WHERE account_id = ?1
             ORDER BY last_watched_at DESC;",
        )?;
        let rows = stmt
            .query_map(params![account_id], |row| {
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
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    /// Exports all local ratings (`LIKE`, `DISLIKE`, etc.) for the active account.
    pub fn list_all_local_ratings(&self, account_id: &str) -> Result<Vec<(String, String, i64)>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let mut stmt = conn.prepare(
            "SELECT video_id, rating, updated_at
             FROM local_ratings
             WHERE account_id = ?1
             ORDER BY updated_at DESC;",
        )?;
        let rows = stmt
            .query_map(params![account_id], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?))
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    /// Exports videos referenced by watch history, ratings, or want-to-watch for the active account.
    pub fn list_videos_by_ids(&self, ids: &[String]) -> Result<Vec<VideoSummary>> {
        if ids.is_empty() {
            return Ok(Vec::new());
        }
        let conn = self.conn.lock().expect("database mutex poisoned");
        let mut out = Vec::new();
        let mut stmt = conn.prepare_cached(
            "SELECT id, channel_id, channel_title, channel_avatar_url, title,
                    thumbnail_url, duration_seconds, duration_text, view_count_text,
                    published_text, is_live, is_short, percent_watched,
                    is_ai_generated, ai_score, ai_reasons, user_ai_report, updated_at
             FROM videos
             WHERE id = ?1;",
        )?;
        for id in ids {
            if let Some(v) = stmt
                .query_row(params![id], |row| {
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
                        is_ai_generated: row.get::<_, i64>(13)? != 0,
                        ai_score: row.get::<_, i64>(14)?.clamp(0, 100) as u8,
                        ai_reasons: row.get(15)?,
                        user_ai_report: row.get::<_, i64>(16)?.clamp(-1, 1) as i8,
                        updated_at: row.get(17)?,
                    })
                })
                .optional()?
            {
                out.push(v);
            }
        }
        Ok(out)
    }

    /// Exports all user AI override reports (`user_ai_report != 0`).
    pub fn list_user_ai_overrides(
        &self,
    ) -> Result<Vec<(String, bool, u8, Option<String>, i8)>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let mut stmt = conn.prepare(
            "SELECT id, is_ai_generated, ai_score, ai_reasons, user_ai_report
             FROM videos
             WHERE user_ai_report != 0;",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)? != 0,
                    r.get::<_, i64>(2)?.clamp(0, 100) as u8,
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, i64>(4)?.clamp(-1, 1) as i8,
                ))
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    /// Clears the active account's local subscriptions, watch progress, want-to-watch,
    /// ratings, muted topics, and flagged AI channels (used by `replace` import mode).
    pub fn clear_active_account_transfer_data(&self, account_id: &str) -> Result<()> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        conn.execute(
            "DELETE FROM local_subscriptions WHERE account_id = ?1;",
            params![account_id],
        )?;
        conn.execute(
            "DELETE FROM watch_progress WHERE account_id = ?1;",
            params![account_id],
        )?;
        conn.execute(
            "DELETE FROM want_to_watch WHERE account_id = ?1;",
            params![account_id],
        )?;
        conn.execute(
            "DELETE FROM local_ratings WHERE account_id = ?1;",
            params![account_id],
        )?;
        conn.execute("DELETE FROM muted_topics;", [])?;
        conn.execute("DELETE FROM ai_channels;", [])?;
        Ok(())
    }

    /// Resets the active account's local data (subscriptions, watch history, want-to-watch,
    /// ratings, muted topics, flagged AI channels, user AI overrides, AI channel playlists,
    /// and cached feed lists) while preserving the account record, sessions, access lock,
    /// smart-cache config/files, and bandwidth telemetry.
    pub fn reset_local_account_data_rows(
        &self,
        account_id: &str,
    ) -> Result<(usize, usize, usize, usize, usize, usize, usize, usize)> {
        let mut conn = self.conn.lock().expect("database mutex poisoned");
        let tx = conn.transaction()?;

        let subs = tx.execute(
            "DELETE FROM local_subscriptions WHERE account_id = ?1;",
            params![account_id],
        )?;
        let history = tx.execute(
            "DELETE FROM watch_progress WHERE account_id = ?1;",
            params![account_id],
        )?;
        let want = tx.execute(
            "DELETE FROM want_to_watch WHERE account_id = ?1;",
            params![account_id],
        )?;
        let ratings = tx.execute(
            "DELETE FROM local_ratings WHERE account_id = ?1;",
            params![account_id],
        )?;
        let muted = tx.execute("DELETE FROM muted_topics;", [])?;
        let ai_channels = tx.execute("DELETE FROM ai_channels;", [])?;
        let ai_overrides = tx.execute(
            "UPDATE videos
             SET user_ai_report = 0, is_ai_generated = 0, ai_score = 0, ai_reasons = NULL, ai_checked = 0
             WHERE user_ai_report != 0;",
            [],
        )?;
        let ai_playlists =
            tx.execute("DELETE FROM meta WHERE key LIKE 'ai_playlists:%';", [])?;

        tx.execute("DELETE FROM feed_items;", [])?;
        tx.execute("DELETE FROM channels;", [])?;
        tx.execute("UPDATE videos SET percent_watched = 0;", [])?;
        tx.execute(
            "DELETE FROM meta WHERE key LIKE 'cont:%' OR key LIKE 'fetched:%';",
            [],
        )?;

        tx.commit()?;
        Ok((
            subs,
            history,
            want,
            ratings,
            muted,
            ai_channels,
            ai_overrides,
            ai_playlists,
        ))
    }

    /// Loads saved AI-curated playlists for a specific channel from `meta`.
    pub fn list_ai_channel_playlists(
        &self,
        channel_id: &str,
    ) -> Result<Vec<crate::models::AiChannelPlaylist>> {
        let key = format!("ai_playlists:{channel_id}");
        let raw = self.get_meta(&key)?.unwrap_or_default();
        if raw.trim().is_empty() {
            return Ok(Vec::new());
        }
        Ok(serde_json::from_str(&raw).unwrap_or_default())
    }

    /// Saves or updates an AI-curated playlist for a channel (most recent first, max 20 per channel).
    pub fn save_ai_channel_playlist(
        &self,
        playlist: &crate::models::AiChannelPlaylist,
    ) -> Result<Vec<crate::models::AiChannelPlaylist>> {
        let mut list = self.list_ai_channel_playlists(&playlist.channel_id)?;
        list.retain(|p| p.id != playlist.id);
        list.insert(0, playlist.clone());
        list.truncate(20);
        let key = format!("ai_playlists:{}", playlist.channel_id);
        let json = serde_json::to_string(&list).unwrap_or_else(|_| "[]".to_string());
        self.set_meta(&key, &json)?;
        Ok(list)
    }

    /// Deletes an AI-curated playlist by ID for a channel.
    pub fn delete_ai_channel_playlist(
        &self,
        channel_id: &str,
        playlist_id: &str,
    ) -> Result<Vec<crate::models::AiChannelPlaylist>> {
        let mut list = self.list_ai_channel_playlists(channel_id)?;
        list.retain(|p| p.id != playlist_id);
        let key = format!("ai_playlists:{channel_id}");
        let json = serde_json::to_string(&list).unwrap_or_else(|_| "[]".to_string());
        self.set_meta(&key, &json)?;
        Ok(list)
    }

    /// Lists cached videos belonging to a specific channel (non-short, non-live).
    pub fn list_channel_cached_videos(
        &self,
        channel_id: &str,
        limit: usize,
    ) -> Result<Vec<VideoSummary>> {
        let conn = self.conn.lock().expect("database mutex poisoned");
        let lim = limit.max(1) as i64;
        let mut stmt = conn.prepare(
            "SELECT id, channel_id, channel_title, channel_avatar_url, title,
                    thumbnail_url, duration_seconds, duration_text, view_count_text,
                    published_text, is_live, is_short, percent_watched,
                    is_ai_generated, ai_score, ai_reasons, user_ai_report, updated_at
             FROM videos
             WHERE channel_id = ?1 AND is_live = 0 AND is_short = 0
             ORDER BY updated_at DESC
             LIMIT ?2;",
        )?;
        let rows = stmt
            .query_map(params![channel_id, lim], |row| {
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
                    is_ai_generated: row.get::<_, i64>(13)? != 0,
                    ai_score: row.get::<_, i64>(14)?.clamp(0, 100) as u8,
                    ai_reasons: row.get(15)?,
                    user_ai_report: row.get::<_, i64>(16)?.clamp(-1, 1) as i8,
                    updated_at: row.get(17)?,
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows)
    }
}

fn row_to_cached_video(row: &rusqlite::Row<'_>) -> rusqlite::Result<CachedVideoEntry> {
    Ok(CachedVideoEntry {
        video_id: row.get(0)?,
        title: row.get(1)?,
        channel_id: row.get(2)?,
        channel_title: row.get(3)?,
        thumbnail_url: row.get(4)?,
        duration_seconds: row.get::<_, Option<i64>>(5)?.map(|d| d.max(0) as u64),
        duration_text: row.get(6)?,
        view_count_text: row.get(7)?,
        published_text: row.get(8)?,
        file_path: row.get(9)?,
        mime_type: row.get(10)?,
        quality_label: row.get(11)?,
        file_size_bytes: row.get::<_, i64>(12)?.max(0) as u64,
        status: row.get(13)?,
        progress_percent: row.get::<_, i64>(14)?.clamp(0, 100) as u8,
        ai_selected: row.get::<_, i64>(15)? != 0,
        ai_reason: row.get(16)?,
        error_message: row.get(17)?,
        created_at: row.get(18)?,
        completed_at: row.get(19)?,
        last_accessed_at: row.get(20)?,
    })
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
            is_local INTEGER NOT NULL DEFAULT 0,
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
            is_ai_generated INTEGER NOT NULL DEFAULT 0,
            ai_checked INTEGER NOT NULL DEFAULT 0,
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
            account_id TEXT NOT NULL DEFAULT '',
            video_id TEXT NOT NULL,
            channel_id TEXT,
            watched_seconds INTEGER NOT NULL DEFAULT 0,
            duration_seconds INTEGER NOT NULL DEFAULT 0,
            percent INTEGER NOT NULL DEFAULT 0,
            is_watched INTEGER NOT NULL DEFAULT 0,
            last_watched_at INTEGER NOT NULL,
            synced_to_google INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (account_id, video_id)
        );
        ",
    )?;

    // Schema v2 migration: safely add `is_ai_generated` column on existing v1 databases.
    let has_ai_col: bool = {
        let mut stmt = conn.prepare("PRAGMA table_info(videos);")?;
        let names = stmt
            .query_map([], |row| row.get::<_, String>(1))?
            .filter_map(|r| r.ok())
            .collect::<Vec<_>>();
        names.iter().any(|n| n == "is_ai_generated")
    };
    if !has_ai_col {
        conn.execute(
            "ALTER TABLE videos ADD COLUMN is_ai_generated INTEGER NOT NULL DEFAULT 0;",
            [],
        )?;
    }

    // Schema v3 migration: add `ai_checked` so each video is checked against /next at most once.
    let has_ai_checked_col: bool = {
        let mut stmt = conn.prepare("PRAGMA table_info(videos);")?;
        let names = stmt
            .query_map([], |row| row.get::<_, String>(1))?
            .filter_map(|r| r.ok())
            .collect::<Vec<_>>();
        names.iter().any(|n| n == "ai_checked")
    };
    if !has_ai_checked_col {
        conn.execute(
            "ALTER TABLE videos ADD COLUMN ai_checked INTEGER NOT NULL DEFAULT 0;",
            [],
        )?;
    }

    // Schema v4 migration: full AI scoring metadata, user self-report override & ai_channels table.
    let existing_cols: Vec<String> = {
        let mut stmt = conn.prepare("PRAGMA table_info(videos);")?;
        let cols = stmt
            .query_map([], |row| row.get::<_, String>(1))?
            .filter_map(|r| r.ok())
            .collect();
        cols
    };
    if !existing_cols.iter().any(|n| n == "ai_score") {
        conn.execute("ALTER TABLE videos ADD COLUMN ai_score INTEGER NOT NULL DEFAULT 0;", [])?;
    }
    if !existing_cols.iter().any(|n| n == "ai_reasons") {
        conn.execute("ALTER TABLE videos ADD COLUMN ai_reasons TEXT;", [])?;
    }
    if !existing_cols.iter().any(|n| n == "user_ai_report") {
        conn.execute("ALTER TABLE videos ADD COLUMN user_ai_report INTEGER NOT NULL DEFAULT 0;", [])?;
    }

    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS ai_channels (
            channel_id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            reported_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS want_to_watch (
            account_id TEXT NOT NULL DEFAULT '',
            video_id TEXT NOT NULL,
            added_at INTEGER NOT NULL,
            PRIMARY KEY (account_id, video_id)
        );

        CREATE TABLE IF NOT EXISTS local_subscriptions (
            account_id TEXT NOT NULL,
            channel_id TEXT NOT NULL,
            title TEXT NOT NULL,
            handle TEXT,
            avatar_url TEXT,
            banner_url TEXT,
            subscriber_count_text TEXT,
            has_new_content INTEGER NOT NULL DEFAULT 0,
            is_live INTEGER NOT NULL DEFAULT 0,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (account_id, channel_id)
        );
        CREATE INDEX IF NOT EXISTS idx_local_subs_account ON local_subscriptions(account_id);

        CREATE TABLE IF NOT EXISTS local_ratings (
            account_id TEXT NOT NULL,
            video_id TEXT NOT NULL,
            rating TEXT NOT NULL,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (account_id, video_id)
        );
        CREATE INDEX IF NOT EXISTS idx_local_ratings_account ON local_ratings(account_id);

        CREATE TABLE IF NOT EXISTS muted_topics (
            topic TEXT PRIMARY KEY,
            source_video_id TEXT,
            created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_muted_topics_created ON muted_topics(created_at DESC);

        CREATE TABLE IF NOT EXISTS bandwidth_hourly (
            hour_bucket INTEGER PRIMARY KEY,
            egress_bytes INTEGER NOT NULL DEFAULT 0,
            ingress_bytes INTEGER NOT NULL DEFAULT 0,
            upstream_rx_bytes INTEGER NOT NULL DEFAULT 0,
            upstream_tx_bytes INTEGER NOT NULL DEFAULT 0,
            requests INTEGER NOT NULL DEFAULT 0
        );
        ",
    )?;

    // Schema v8 migration: safely add `is_local` to `accounts` and scope `watch_progress` /
    // `want_to_watch` by `account_id`, preserving all existing user rows.
    let has_account_is_local: bool = {
        let mut stmt = conn.prepare("PRAGMA table_info(accounts);")?;
        let names: Vec<String> = stmt
            .query_map([], |row| row.get::<_, String>(1))?
            .filter_map(|r| r.ok())
            .collect();
        names.iter().any(|n| n == "is_local")
    };
    if !has_account_is_local {
        conn.execute(
            "ALTER TABLE accounts ADD COLUMN is_local INTEGER NOT NULL DEFAULT 0;",
            [],
        )?;
    }

    let wp_has_account_id: bool = {
        let mut stmt = conn.prepare("PRAGMA table_info(watch_progress);")?;
        let names: Vec<String> = stmt
            .query_map([], |row| row.get::<_, String>(1))?
            .filter_map(|r| r.ok())
            .collect();
        names.iter().any(|n| n == "account_id")
    };
    if !wp_has_account_id {
        conn.execute_batch(
            "
            ALTER TABLE watch_progress RENAME TO watch_progress_old;
            CREATE TABLE watch_progress (
                account_id TEXT NOT NULL DEFAULT '',
                video_id TEXT NOT NULL,
                channel_id TEXT,
                watched_seconds INTEGER NOT NULL DEFAULT 0,
                duration_seconds INTEGER NOT NULL DEFAULT 0,
                percent INTEGER NOT NULL DEFAULT 0,
                is_watched INTEGER NOT NULL DEFAULT 0,
                last_watched_at INTEGER NOT NULL,
                synced_to_google INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (account_id, video_id)
            );
            INSERT OR IGNORE INTO watch_progress (
                account_id, video_id, channel_id, watched_seconds, duration_seconds,
                percent, is_watched, last_watched_at, synced_to_google
            )
            SELECT
                COALESCE((SELECT value FROM meta WHERE key = 'active_account_id'), ''),
                video_id, channel_id, watched_seconds, duration_seconds,
                percent, is_watched, last_watched_at, synced_to_google
            FROM watch_progress_old;
            DROP TABLE watch_progress_old;
            ",
        )?;
    }

    let wtw_has_account_id: bool = {
        let mut stmt = conn.prepare("PRAGMA table_info(want_to_watch);")?;
        let names: Vec<String> = stmt
            .query_map([], |row| row.get::<_, String>(1))?
            .filter_map(|r| r.ok())
            .collect();
        names.iter().any(|n| n == "account_id")
    };
    if !wtw_has_account_id {
        conn.execute_batch(
            "
            ALTER TABLE want_to_watch RENAME TO want_to_watch_old;
            CREATE TABLE want_to_watch (
                account_id TEXT NOT NULL DEFAULT '',
                video_id TEXT NOT NULL,
                added_at INTEGER NOT NULL,
                PRIMARY KEY (account_id, video_id)
            );
            INSERT OR IGNORE INTO want_to_watch (account_id, video_id, added_at)
            SELECT
                COALESCE((SELECT value FROM meta WHERE key = 'active_account_id'), ''),
                video_id, added_at
            FROM want_to_watch_old;
            DROP TABLE want_to_watch_old;
            ",
        )?;
    }

    conn.execute_batch(
        "
        CREATE INDEX IF NOT EXISTS idx_watch_progress_channel ON watch_progress(account_id, channel_id);
        CREATE INDEX IF NOT EXISTS idx_watch_progress_recent ON watch_progress(account_id, last_watched_at DESC);
        CREATE INDEX IF NOT EXISTS idx_want_to_watch_added ON want_to_watch(account_id, added_at DESC);

        CREATE TABLE IF NOT EXISTS cached_videos (
            video_id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            channel_id TEXT,
            channel_title TEXT,
            thumbnail_url TEXT,
            duration_seconds INTEGER,
            duration_text TEXT,
            view_count_text TEXT,
            published_text TEXT,
            file_path TEXT NOT NULL,
            mime_type TEXT NOT NULL DEFAULT 'video/mp4',
            quality_label TEXT,
            file_size_bytes INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'queued',
            progress_percent INTEGER NOT NULL DEFAULT 0,
            ai_selected INTEGER NOT NULL DEFAULT 0,
            ai_reason TEXT,
            error_message TEXT,
            created_at INTEGER NOT NULL,
            completed_at INTEGER,
            last_accessed_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_cached_videos_status ON cached_videos(status, last_accessed_at ASC);
        ",
    )?;

    conn.execute(
        "INSERT INTO meta (key, value) VALUES ('schema_version', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
        params![CURRENT_SCHEMA_VERSION.to_string()],
    )?;

    Ok(())
}

fn active_account_scope_conn(conn: &Connection) -> String {
    conn.query_row(
        "SELECT value FROM meta WHERE key = 'active_account_id';",
        [],
        |r| r.get::<_, String>(0),
    )
    .optional()
    .ok()
    .flatten()
    .unwrap_or_default()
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
            is_ai_generated: false,
            ai_score: 0,
            ai_reasons: None,
            user_ai_report: 0,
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

    #[test]
    fn manages_want_to_watch_tags() {
        let db = Database::open_in_memory().expect("open in-memory db");
        let sample = VideoSummary {
            id: "wtw12345678".into(),
            channel_id: Some("UC1".into()),
            channel_title: Some("Saved Chan".into()),
            channel_avatar_url: None,
            title: "Save Me For Later".into(),
            thumbnail_url: None,
            duration_seconds: Some(600),
            duration_text: Some("10:00".into()),
            view_count_text: None,
            published_text: None,
            is_live: false,
            is_short: false,
            percent_watched: 0,
            is_ai_generated: false,
            ai_score: 0,
            ai_reasons: None,
            user_ai_report: 0,
            updated_at: 100,
        };

        db.set_want_to_watch(&sample, true).expect("tag");
        assert_eq!(db.list_want_to_watch_ids().unwrap(), vec!["wtw12345678"]);
        assert_eq!(db.list_want_to_watch(50).unwrap().len(), 1);

        db.set_want_to_watch(&sample, false).expect("untag");
        assert!(db.list_want_to_watch_ids().unwrap().is_empty());
        assert!(db.list_want_to_watch(50).unwrap().is_empty());
    }

    #[test]
    fn manages_muted_topics() {
        let db = Database::open_in_memory().expect("open in-memory db");
        db.add_muted_topic("  Drama Podcast  ", Some("vid99"))
            .expect("add topic");
        let list = db.list_muted_topics().expect("list");
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].topic, "drama podcast");
        assert_eq!(list[0].source_video_id.as_deref(), Some("vid99"));

        db.remove_muted_topic("DRAMA PODCAST")
            .expect("remove topic");
        assert!(db.list_muted_topics().expect("list after").is_empty());
    }

    #[test]
    fn manages_multiple_accounts_and_active_selection() {
        let db = Database::open_in_memory().expect("open in-memory db");
        let a1 = Account {
            id: "@alpha".into(),
            display_name: "Alpha".into(),
            handle: Some("@alpha".into()),
            avatar_url: None,
            is_premium: true,
            is_local: false,
            updated_at: 100,
        };
        let a2 = Account {
            id: "@beta".into(),
            display_name: "Beta".into(),
            handle: Some("@beta".into()),
            avatar_url: None,
            is_premium: false,
            is_local: false,
            updated_at: 200,
        };
        db.upsert_account(&a1).unwrap();
        db.upsert_account(&a2).unwrap();
        assert_eq!(db.list_accounts().unwrap().len(), 2);

        db.set_active_account_id(Some("@alpha")).unwrap();
        assert_eq!(db.get_active_account().unwrap().unwrap().id, "@alpha");

        db.delete_account("@alpha").unwrap();
        assert_eq!(db.get_active_account().unwrap().unwrap().id, "@beta");
    }

    #[test]
    fn isolates_local_account_data_and_cleans_up_on_delete() {
        let db = Database::open_in_memory().expect("open in-memory db");
        let alice = db.create_local_account("Alice", Some("alice_yt"), None).unwrap();
        assert!(alice.is_local);
        assert_eq!(alice.handle.as_deref(), Some("@alice_yt"));
        assert!(db.is_active_account_local());

        let v_alice = VideoSummary {
            id: "vid_alice".into(),
            channel_id: Some("UC_alice".into()),
            channel_title: Some("Alice Channel".into()),
            channel_avatar_url: None,
            title: "Alice Video".into(),
            thumbnail_url: None,
            duration_seconds: Some(120),
            duration_text: Some("2:00".into()),
            view_count_text: None,
            published_text: None,
            is_live: false,
            is_short: false,
            percent_watched: 0,
            is_ai_generated: false,
            ai_score: 0,
            ai_reasons: None,
            user_ai_report: 0,
            updated_at: 100,
        };
        db.upsert_video_metadata(&v_alice).unwrap();
        db.upsert_watch_progress(&WatchProgress {
            video_id: "vid_alice".into(),
            channel_id: Some("UC_alice".into()),
            watched_seconds: 90,
            duration_seconds: 120,
            percent: 75,
            is_watched: false,
            last_watched_at: 500,
            synced_to_google: false,
        })
        .unwrap();
        db.set_want_to_watch(&v_alice, true).unwrap();
        db.set_local_rating(&alice.id, "vid_alice", "LIKE").unwrap();
        db.save_local_subscription(
            &alice.id,
            &Channel {
                id: "UC_alice".into(),
                title: "Alice Channel".into(),
                handle: Some("@alice_ch".into()),
                avatar_url: None,
                banner_url: None,
                subscriber_count_text: None,
                is_subscribed: true,
                has_new_content: false,
                is_live: false,
                updated_at: 500,
            },
        )
        .unwrap();

        assert_eq!(db.load_local_subscriptions(&alice.id).unwrap().len(), 1);
        assert!(db.is_local_subscribed(&alice.id, "UC_alice").unwrap());
        assert_eq!(db.list_local_liked_videos(&alice.id, 10).unwrap().len(), 1);
        assert_eq!(db.get_local_rating(&alice.id, "vid_alice").unwrap().as_deref(), Some("LIKE"));

        // Create second local account Bob and verify complete isolation.
        let bob = db.create_local_account("Bob", None, None).unwrap();
        assert_eq!(db.load_local_subscriptions(&bob.id).unwrap().len(), 0);
        assert!(db.get_watch_progress("vid_alice").unwrap().is_none());
        assert!(db.list_want_to_watch_ids().unwrap().is_empty());
        assert!(db.list_local_liked_videos(&bob.id, 10).unwrap().is_empty());
        assert_eq!(db.user_stats().unwrap().subscribed_channels, 0);

        // Delete Alice and verify Bob remains intact.
        db.delete_account(&alice.id).unwrap();
        assert!(db.load_local_subscriptions(&alice.id).unwrap().is_empty());
        assert!(db.list_local_liked_videos(&alice.id, 10).unwrap().is_empty());
        assert_eq!(db.list_accounts().unwrap().len(), 1);
        assert_eq!(db.list_accounts().unwrap()[0].id, bob.id);
    }

    #[test]
    fn cached_videos_crud_and_candidate_selection() {
        let db = Database::open_in_memory().expect("in-memory db");
        let v1 = VideoSummary {
            id: "cand1111111".into(),
            channel_id: Some("UC1".into()),
            channel_title: Some("Ch 1".into()),
            channel_avatar_url: None,
            title: "Great Rust Video".into(),
            thumbnail_url: None,
            duration_seconds: Some(600),
            duration_text: Some("10:00".into()),
            view_count_text: Some("10K views".into()),
            published_text: Some("1 day ago".into()),
            is_live: false,
            is_short: false,
            percent_watched: 0,
            is_ai_generated: false,
            ai_score: 0,
            ai_reasons: None,
            user_ai_report: 0,
            updated_at: 100,
        };
        let v_short = VideoSummary {
            id: "short222222".into(),
            is_short: true,
            ..v1.clone()
        };
        db.save_feed_page(FeedKind::Home, "", &[v1.clone(), v_short], None, 100, false)
            .expect("save home");

        let candidates = db.list_smart_cache_candidates("home", 30, 10).unwrap();
        assert_eq!(candidates.len(), 1);
        assert_eq!(candidates[0].id, "cand1111111");

        let entry = CachedVideoEntry {
            video_id: "cand1111111".into(),
            title: "Great Rust Video".into(),
            channel_id: Some("UC1".into()),
            channel_title: Some("Ch 1".into()),
            thumbnail_url: None,
            duration_seconds: Some(600),
            duration_text: Some("10:00".into()),
            view_count_text: Some("10K views".into()),
            published_text: Some("1 day ago".into()),
            file_path: "/tmp/cand1111111.mp4".into(),
            mime_type: "video/mp4".into(),
            quality_label: Some("720p".into()),
            file_size_bytes: 0,
            status: "downloading".into(),
            progress_percent: 10,
            ai_selected: true,
            ai_reason: Some("Matches Rust interest".into()),
            error_message: None,
            created_at: 100,
            completed_at: None,
            last_accessed_at: 100,
        };
        db.upsert_cached_video(&entry).unwrap();
        assert!(db.list_smart_cache_candidates("home", 30, 10).unwrap().is_empty());

        db.update_cached_video_state(
            "cand1111111",
            "ready",
            100,
            12_345_678,
            Some("720p"),
            None,
            Some(120),
        )
        .unwrap();
        let fetched = db.get_cached_video("cand1111111").unwrap().unwrap();
        assert_eq!(fetched.status, "ready");
        assert_eq!(fetched.file_size_bytes, 12_345_678);
        assert!(fetched.ai_selected);

        let deleted = db.delete_cached_video("cand1111111").unwrap();
        assert_eq!(deleted.as_deref(), Some("/tmp/cand1111111.mp4"));
        assert!(db.list_cached_videos().unwrap().is_empty());
    }

    #[test]
    fn builds_local_feed_signals_and_filters_seeds() {
        let db = Database::open_in_memory().expect("in-memory db");
        let acc = db.active_account_scope();
        let now = chrono::Utc::now().timestamp();

        let mk = |id: &str, ch: &str, title: &str, is_ai: bool| VideoSummary {
            id: id.into(),
            channel_id: Some(ch.into()),
            channel_title: Some(ch.into()),
            channel_avatar_url: None,
            title: title.into(),
            thumbnail_url: None,
            duration_seconds: Some(600),
            duration_text: Some("10:00".into()),
            view_count_text: None,
            published_text: Some("1 day ago".into()),
            is_live: false,
            is_short: false,
            percent_watched: 0,
            is_ai_generated: is_ai,
            ai_score: if is_ai { 100 } else { 0 },
            ai_reasons: None,
            user_ai_report: 0,
            updated_at: now,
        };

        let v_good = mk("good1", "ch_rust", "Rust Async Internals", false);
        let v_muted = mk("muted1", "ch_news", "Crypto Drama Explained", false);
        let v_ai = mk("ai1", "ch_slop", "Synthetic AI Story", true);
        let v_bad = mk("bad1", "ch_bad", "Bad Clickbait", false);
        let v_like = mk("like1", "ch_rust", "Tokio Runtime Tour", false);
        let v_save = mk("save1", "ch_sys", "Linux Profiling Guide", false);

        for v in [&v_good, &v_muted, &v_ai, &v_bad, &v_like, &v_save] {
            db.upsert_video_metadata(v).unwrap();
        }
        db.add_muted_topic("crypto drama", None).unwrap();
        db.set_local_rating(&acc, "bad1", "DISLIKE").unwrap();
        db.set_local_rating(&acc, "like1", "LIKE").unwrap();
        db.set_want_to_watch(&v_save, true).unwrap();

        for (id, ch, pct, ts) in [
            ("good1", "ch_rust", 90, now),
            ("muted1", "ch_news", 95, now - 10),
            ("ai1", "ch_slop", 80, now - 20),
            ("bad1", "ch_bad", 50, now - 30),
        ] {
            db.upsert_watch_progress(&WatchProgress {
                video_id: id.into(),
                channel_id: Some(ch.into()),
                watched_seconds: 300,
                duration_seconds: 600,
                percent: pct,
                is_watched: pct >= 85,
                last_watched_at: ts,
                synced_to_google: false,
            })
            .unwrap();
        }

        let signals = db.build_local_feed_signals(&acc).unwrap();
        // Muted, AI, and disliked videos must NOT appear in seeds.
        assert!(signals.seed_video_ids.contains(&"good1".to_string()));
        assert!(signals.seed_video_ids.contains(&"like1".to_string()));
        assert!(signals.seed_video_ids.contains(&"save1".to_string()));
        assert!(!signals.seed_video_ids.contains(&"muted1".to_string()));
        assert!(!signals.seed_video_ids.contains(&"ai1".to_string()));
        assert!(!signals.seed_video_ids.contains(&"bad1".to_string()));

        // Affinity: liked+watched ch_rust > disliked ch_bad.
        assert!(
            signals.channel_affinity.get("ch_rust").copied().unwrap_or(0.0)
                > signals.channel_affinity.get("ch_bad").copied().unwrap_or(0.0)
        );
        // Keyword weights should capture engaged terms and exclude muted terms.
        assert!(signals.keyword_weights.contains_key("rust"));
        assert!(signals.keyword_weights.contains_key("tokio"));
        assert!(!signals.keyword_weights.contains_key("crypto"));
    }
}
