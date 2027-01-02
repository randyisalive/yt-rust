use std::collections::HashSet;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::cache::{Database, FlaggedAiChannel, MutedTopic};
use crate::error::{CoreError, Result};
use crate::models::{BlockedChannel, Channel, LocalPlaylist, VideoSummary, WatchProgress};

pub const EXPORT_FORMAT_VERSION: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportedRating {
    pub video_id: String,
    pub rating: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportedAiOverride {
    pub video_id: String,
    pub is_ai_generated: bool,
    pub ai_score: u8,
    pub ai_reasons: Option<String>,
    pub user_ai_report: i8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportedLocalPlaylist {
    pub playlist: LocalPlaylist,
    pub video_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportedNotInterested {
    pub video_id: String,
    pub channel_id: Option<String>,
    pub reason: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct YoutubeDataExport {
    pub app: String,
    pub format_version: u32,
    pub exported_at: String,
    pub account_id: String,
    pub subscriptions: Vec<Channel>,
    pub watch_history: Vec<WatchProgress>,
    pub want_to_watch: Vec<VideoSummary>,
    pub ratings: Vec<ExportedRating>,
    pub videos: Vec<VideoSummary>,
    pub muted_topics: Vec<MutedTopic>,
    pub flagged_ai_channels: Vec<FlaggedAiChannel>,
    pub ai_overrides: Vec<ExportedAiOverride>,
    #[serde(default)]
    pub local_playlists: Vec<ExportedLocalPlaylist>,
    #[serde(default)]
    pub blocked_channels: Vec<BlockedChannel>,
    #[serde(default)]
    pub not_interested: Vec<ExportedNotInterested>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preferences: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DataImportSummary {
    pub detected_format: String,
    pub mode: String,
    pub subscriptions_imported: usize,
    pub watch_history_imported: usize,
    pub want_to_watch_imported: usize,
    pub ratings_imported: usize,
    pub muted_topics_imported: usize,
    pub flagged_ai_channels_imported: usize,
    pub ai_overrides_imported: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preferences: Option<Value>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DataResetSummary {
    pub account_id: String,
    pub subscriptions_deleted: usize,
    pub watch_history_deleted: usize,
    pub want_to_watch_deleted: usize,
    pub ratings_deleted: usize,
    pub muted_topics_deleted: usize,
    pub flagged_ai_channels_deleted: usize,
    pub ai_overrides_cleared: usize,
    pub ai_playlists_deleted: usize,
    pub message: String,
}

/// Resets the active account's local data (subscriptions, watch history, Want to Watch,
/// ratings, muted topics, flagged AI channels, user AI overrides, AI channel playlists,
/// and cached feed lists) while preserving the account itself, sessions, access lock,
/// smart-cache config/files, and bandwidth telemetry.
pub fn reset_local_account_data(db: &Database) -> Result<DataResetSummary> {
    let account_id = db.active_account_scope();
    let (
        subscriptions_deleted,
        watch_history_deleted,
        want_to_watch_deleted,
        ratings_deleted,
        muted_topics_deleted,
        flagged_ai_channels_deleted,
        ai_overrides_cleared,
        ai_playlists_deleted,
    ) = db.reset_local_account_data_rows(&account_id)?;

    let message = format!(
        "Reset local account data: removed {subscriptions_deleted} subscriptions, {watch_history_deleted} history items, {want_to_watch_deleted} Want to Watch, {ratings_deleted} ratings, {muted_topics_deleted} muted topics, {flagged_ai_channels_deleted} flagged AI channels, {ai_overrides_cleared} AI overrides, and {ai_playlists_deleted} AI playlists."
    );

    Ok(DataResetSummary {
        account_id,
        subscriptions_deleted,
        watch_history_deleted,
        want_to_watch_deleted,
        ratings_deleted,
        muted_topics_deleted,
        flagged_ai_channels_deleted,
        ai_overrides_cleared,
        ai_playlists_deleted,
        message,
    })
}

/// Exports the active account's YouTube data (subscriptions, watch history, Want to Watch,
/// ratings, video metadata, muted topics, AI flags, and optional UI preferences) into a portable JSON struct.
pub fn export_youtube_data(db: &Database, preferences: Option<Value>) -> Result<YoutubeDataExport> {
    let account_id = db.active_account_scope();

    let mut subscriptions = db.load_local_subscriptions(&account_id)?;
    if subscriptions.is_empty() {
        subscriptions = db.load_subscribed_channels().unwrap_or_default();
    }

    let watch_history = db.list_all_watch_progress(&account_id)?;
    let want_to_watch = db.list_want_to_watch(10_000)?;
    let ratings: Vec<ExportedRating> = db
        .list_all_local_ratings(&account_id)?
        .into_iter()
        .map(|(video_id, rating, updated_at)| ExportedRating {
            video_id,
            rating,
            updated_at,
        })
        .collect();

    let mut referenced_ids = HashSet::new();
    for wp in &watch_history {
        referenced_ids.insert(wp.video_id.clone());
    }
    for r in &ratings {
        referenced_ids.insert(r.video_id.clone());
    }
    for v in &want_to_watch {
        referenced_ids.insert(v.id.clone());
    }

    let playlists = db.list_local_playlists(&account_id).unwrap_or_default();
    let mut local_playlists = Vec::with_capacity(playlists.len());
    for pl in playlists {
        let items = db
            .get_local_playlist_videos(&account_id, &pl.id, 5000)
            .unwrap_or_default();
        let video_ids: Vec<String> = items.into_iter().map(|v| {
            referenced_ids.insert(v.id.clone());
            v.id
        }).collect();
        local_playlists.push(ExportedLocalPlaylist {
            playlist: pl,
            video_ids,
        });
    }

    let blocked_channels = db.list_blocked_channels(&account_id).unwrap_or_default();
    let not_interested: Vec<ExportedNotInterested> = db
        .list_not_interested_video_ids(&account_id)
        .unwrap_or_default()
        .into_iter()
        .map(|(video_id, channel_id, reason, created_at)| ExportedNotInterested {
            video_id,
            channel_id,
            reason,
            created_at,
        })
        .collect();

    let id_vec: Vec<String> = referenced_ids.into_iter().collect();
    let videos = db.list_videos_by_ids(&id_vec)?;

    let muted_topics = db.list_muted_topics()?;
    let flagged_ai_channels = db.list_flagged_ai_channels()?;
    let ai_overrides: Vec<ExportedAiOverride> = db
        .list_user_ai_overrides()?
        .into_iter()
        .map(
            |(video_id, is_ai_generated, ai_score, ai_reasons, user_ai_report)| {
                ExportedAiOverride {
                    video_id,
                    is_ai_generated,
                    ai_score,
                    ai_reasons,
                    user_ai_report,
                }
            },
        )
        .collect();

    Ok(YoutubeDataExport {
        app: "yt-rust".to_string(),
        format_version: EXPORT_FORMAT_VERSION,
        exported_at: Utc::now().to_rfc3339(),
        account_id,
        subscriptions,
        watch_history,
        want_to_watch,
        ratings,
        videos,
        muted_topics,
        flagged_ai_channels,
        ai_overrides,
        local_playlists,
        blocked_channels,
        not_interested,
        preferences,
    })
}

/// Exports subscriptions as a portable YouTube Takeout-compatible CSV (`Channel Id,Channel Url,Channel Title`).
pub fn export_subscriptions_csv(db: &Database) -> Result<String> {
    let account_id = db.active_account_scope();
    let mut subs = db.load_local_subscriptions(&account_id)?;
    if subs.is_empty() {
        subs = db.load_subscribed_channels().unwrap_or_default();
    }

    let mut out = String::from("Channel Id,Channel Url,Channel Title\n");
    for ch in subs {
        let url = format!("https://www.youtube.com/channel/{}", ch.id);
        out.push_str(&format!(
            "{},{},{}\n",
            csv_escape(&ch.id),
            csv_escape(&url),
            csv_escape(&ch.title)
        ));
    }
    Ok(out)
}

/// Auto-detects format (`yt-rust` JSON backup, Google Takeout `watch-history.json`,
/// or Google Takeout `subscriptions.csv`) and imports data into the active account.
pub fn import_youtube_data_content(
    db: &Database,
    raw: &str,
    mode: &str,
) -> Result<DataImportSummary> {
    let trimmed = raw.trim().trim_start_matches('\u{feff}');
    if trimmed.is_empty() {
        return Err(CoreError::Internal("Import file is empty.".to_string()));
    }
    let normalized_mode = if mode.eq_ignore_ascii_case("replace") {
        "replace"
    } else {
        "merge"
    };

    if trimmed.starts_with('{') {
        let backup: YoutubeDataExport = serde_json::from_str(trimmed)
            .map_err(|e| CoreError::Internal(format!("Invalid yt-rust JSON backup: {e}")))?;
        return import_ytrust_backup(db, backup, normalized_mode);
    }

    if trimmed.starts_with('[') {
        let items: Vec<Value> = serde_json::from_str(trimmed)
            .map_err(|e| CoreError::Internal(format!("Invalid YouTube Takeout JSON: {e}")))?;
        return import_takeout_watch_history(db, &items, normalized_mode);
    }

    import_takeout_subscriptions_csv(db, trimmed, normalized_mode)
}

fn import_ytrust_backup(
    db: &Database,
    backup: YoutubeDataExport,
    mode: &str,
) -> Result<DataImportSummary> {
    let account_id = db.active_account_scope();
    if mode == "replace" {
        db.clear_active_account_transfer_data(&account_id)?;
    }

    for v in &backup.videos {
        let _ = db.upsert_video_metadata(v);
    }

    let mut subs_count = 0usize;
    for mut ch in backup.subscriptions {
        if ch.id.trim().is_empty() {
            continue;
        }
        ch.is_subscribed = true;
        db.save_local_subscription(&account_id, &ch)?;
        subs_count += 1;
    }

    let mut history_count = 0usize;
    for wp in &backup.watch_history {
        if wp.video_id.trim().is_empty() {
            continue;
        }
        db.upsert_watch_progress(wp)?;
        history_count += 1;
    }

    let mut wtw_count = 0usize;
    for v in &backup.want_to_watch {
        if v.id.trim().is_empty() {
            continue;
        }
        db.set_want_to_watch(v, true)?;
        wtw_count += 1;
    }

    let mut ratings_count = 0usize;
    for r in &backup.ratings {
        if r.video_id.trim().is_empty() {
            continue;
        }
        db.set_local_rating(&account_id, &r.video_id, &r.rating)?;
        ratings_count += 1;
    }

    let mut muted_count = 0usize;
    for m in &backup.muted_topics {
        if m.topic.trim().is_empty() {
            continue;
        }
        db.add_muted_topic(&m.topic, m.source_video_id.as_deref())?;
        muted_count += 1;
    }

    let mut ai_ch_count = 0usize;
    for ch in &backup.flagged_ai_channels {
        if ch.channel_id.trim().is_empty() {
            continue;
        }
        db.flag_channel_ai(&ch.channel_id, &ch.title, true)?;
        ai_ch_count += 1;
    }

    let mut ai_ov_count = 0usize;
    for ov in &backup.ai_overrides {
        if ov.video_id.trim().is_empty() {
            continue;
        }
        db.set_video_ai_eval(
            &ov.video_id,
            ov.is_ai_generated,
            ov.ai_score,
            ov.ai_reasons.as_deref(),
            ov.user_ai_report,
        )?;
        ai_ov_count += 1;
    }

    let video_map: std::collections::HashMap<String, VideoSummary> = backup
        .videos
        .into_iter()
        .map(|v| (v.id.clone(), v))
        .collect();
    for exp_pl in backup.local_playlists {
        db.upsert_local_playlist(
            &account_id,
            &exp_pl.playlist.id,
            &exp_pl.playlist.title,
            exp_pl.playlist.description.as_deref(),
            exp_pl.playlist.thumbnail_url.as_deref(),
            exp_pl.playlist.is_system,
        )?;
        for vid in exp_pl.video_ids {
            if let Some(v) = video_map.get(&vid) {
                let _ = db.add_video_to_local_playlist(&account_id, &exp_pl.playlist.id, v);
            }
        }
    }
    for b in backup.blocked_channels {
        let _ = db.set_blocked_channel(&account_id, &b.channel_id, &b.title, true);
    }
    for ni in backup.not_interested {
        let _ = db.mark_not_interested(
            &account_id,
            &ni.video_id,
            ni.channel_id.as_deref(),
            ni.reason.as_deref(),
        );
    }

    let message = format!(
        "Imported backup ({mode}): {subs_count} subscriptions, {history_count} history items, {wtw_count} Want to Watch, {ratings_count} ratings, {muted_count} muted topics."
    );

    Ok(DataImportSummary {
        detected_format: "yt-rust-json".to_string(),
        mode: mode.to_string(),
        subscriptions_imported: subs_count,
        watch_history_imported: history_count,
        want_to_watch_imported: wtw_count,
        ratings_imported: ratings_count,
        muted_topics_imported: muted_count,
        flagged_ai_channels_imported: ai_ch_count,
        ai_overrides_imported: ai_ov_count,
        preferences: backup.preferences,
        message,
    })
}

fn import_takeout_subscriptions_csv(
    db: &Database,
    csv_text: &str,
    mode: &str,
) -> Result<DataImportSummary> {
    let account_id = db.active_account_scope();
    let rows = parse_csv(csv_text);
    if rows.is_empty() {
        return Err(CoreError::Internal("CSV file contains no rows.".to_string()));
    }

    let header: Vec<String> = rows[0]
        .iter()
        .map(|h| h.trim().to_ascii_lowercase())
        .collect();
    let id_idx = header
        .iter()
        .position(|h| h == "channel id" || h == "channel_id" || h == "id");
    let title_idx = header
        .iter()
        .position(|h| h == "channel title" || h == "channel_title" || h == "title" || h == "name");

    let (Some(id_col), title_col) = (id_idx, title_idx) else {
        return Err(CoreError::Internal(
            "Unrecognized CSV format. Expected YouTube Takeout subscriptions.csv with 'Channel Id' column."
                .to_string(),
        ));
    };

    if mode == "replace" {
        db.clear_active_account_transfer_data(&account_id)?;
    }

    let now = Utc::now().timestamp();
    let mut imported = 0usize;
    for row in rows.iter().skip(1) {
        let Some(raw_id) = row.get(id_col).map(|s| s.trim()) else {
            continue;
        };
        if raw_id.is_empty() {
            continue;
        }
        let title = title_col
            .and_then(|i| row.get(i))
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .unwrap_or(raw_id)
            .to_string();

        let ch = Channel {
            id: raw_id.to_string(),
            title,
            handle: None,
            avatar_url: None,
            banner_url: None,
            subscriber_count_text: None,
            is_subscribed: true,
            has_new_content: false,
            is_live: false,
            updated_at: now,
        };
        db.save_local_subscription(&account_id, &ch)?;
        imported += 1;
    }

    Ok(DataImportSummary {
        detected_format: "takeout-subscriptions-csv".to_string(),
        mode: mode.to_string(),
        subscriptions_imported: imported,
        watch_history_imported: 0,
        want_to_watch_imported: 0,
        ratings_imported: 0,
        muted_topics_imported: 0,
        flagged_ai_channels_imported: 0,
        ai_overrides_imported: 0,
        preferences: None,
        message: format!("Imported {imported} subscription(s) from YouTube Takeout CSV ({mode})."),
    })
}

fn import_takeout_watch_history(
    db: &Database,
    items: &[Value],
    mode: &str,
) -> Result<DataImportSummary> {
    let account_id = db.active_account_scope();
    if mode == "replace" {
        db.clear_active_account_transfer_data(&account_id)?;
    }

    let mut imported = 0usize;
    for item in items.iter().take(10_000) {
        let Some(title_url) = item.get("titleUrl").and_then(|v| v.as_str()) else {
            continue;
        };
        let Some(video_id) = extract_youtube_video_id(title_url) else {
            continue;
        };
        let raw_title = item
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("Watched Video");
        let title = raw_title
            .strip_prefix("Watched ")
            .unwrap_or(raw_title)
            .trim()
            .to_string();

        let channel_title = item
            .pointer("/subtitles/0/name")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        let channel_id = item
            .pointer("/subtitles/0/url")
            .and_then(|v| v.as_str())
            .and_then(|u| u.rsplit('/').next())
            .filter(|id| id.starts_with("UC"))
            .map(|s| s.to_string());
        let last_watched_at = item
            .get("time")
            .and_then(|v| v.as_str())
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|dt| dt.timestamp())
            .unwrap_or_else(|| Utc::now().timestamp());

        let video = VideoSummary {
            id: video_id.clone(),
            channel_id: channel_id.clone(),
            channel_title,
            channel_avatar_url: None,
            title,
            thumbnail_url: Some(format!("https://i.ytimg.com/vi/{video_id}/hqdefault.jpg")),
            duration_seconds: None,
            duration_text: None,
            view_count_text: None,
            published_text: None,
            is_live: false,
            is_short: false,
            percent_watched: 100,
            is_ai_generated: false,
            ai_score: 0,
            ai_reasons: None,
            user_ai_report: 0,
            recommendation_reason: None,
            topic_cluster: None,
            updated_at: last_watched_at,
        };
        let _ = db.upsert_video_metadata(&video);
        db.upsert_watch_progress(&WatchProgress {
            video_id,
            channel_id,
            watched_seconds: 0,
            duration_seconds: 0,
            percent: 100,
            is_watched: true,
            last_watched_at,
            synced_to_google: false,
        })?;
        imported += 1;
    }

    Ok(DataImportSummary {
        detected_format: "takeout-watch-history-json".to_string(),
        mode: mode.to_string(),
        subscriptions_imported: 0,
        watch_history_imported: imported,
        want_to_watch_imported: 0,
        ratings_imported: 0,
        muted_topics_imported: 0,
        flagged_ai_channels_imported: 0,
        ai_overrides_imported: 0,
        preferences: None,
        message: format!("Imported {imported} watch history item(s) from YouTube Takeout JSON ({mode})."),
    })
}

fn extract_youtube_video_id(raw_url: &str) -> Option<String> {
    let parsed = url::Url::parse(raw_url).ok()?;
    let host = parsed.host_str()?.to_ascii_lowercase();
    if host.contains("youtube.com") {
        for (k, v) in parsed.query_pairs() {
            if k == "v" && !v.is_empty() {
                return Some(v.to_string());
            }
        }
        let segs: Vec<&str> = parsed.path_segments()?.collect();
        if segs.len() >= 2 && (segs[0] == "shorts" || segs[0] == "embed") {
            return Some(segs[1].to_string());
        }
    } else if host == "youtu.be" {
        let seg = parsed.path_segments()?.next()?;
        if !seg.is_empty() {
            return Some(seg.to_string());
        }
    }
    None
}

fn csv_escape(field: &str) -> String {
    if field.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", field.replace('"', "\"\""))
    } else {
        field.to_string()
    }
}

/// Minimal RFC 4180 CSV parser supporting quoted fields and escaped quotes.
fn parse_csv(input: &str) -> Vec<Vec<String>> {
    let mut rows = Vec::new();
    let mut current_row = Vec::new();
    let mut current_field = String::new();
    let mut in_quotes = false;
    let mut chars = input.chars().peekable();

    while let Some(c) = chars.next() {
        if in_quotes {
            if c == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    current_field.push('"');
                } else {
                    in_quotes = false;
                }
            } else {
                current_field.push(c);
            }
        } else {
            match c {
                '"' => in_quotes = true,
                ',' => {
                    current_row.push(std::mem::take(&mut current_field));
                }
                '\n' => {
                    current_row.push(std::mem::take(&mut current_field));
                    if current_row.iter().any(|f| !f.trim().is_empty()) {
                        rows.push(std::mem::take(&mut current_row));
                    } else {
                        current_row.clear();
                    }
                }
                '\r' => {}
                _ => current_field.push(c),
            }
        }
    }

    if !current_field.is_empty() || !current_row.is_empty() {
        current_row.push(current_field);
        if current_row.iter().any(|f| !f.trim().is_empty()) {
            rows.push(current_row);
        }
    }
    rows
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn round_trips_ytrust_json_export_and_import() {
        let src = Database::open_in_memory().unwrap();
        let acc = src.create_local_account("Alice", None, None).unwrap();
        src.save_local_subscription(
            &acc.id,
            &Channel {
                id: "UCabc123".into(),
                title: "Rust, Async & More".into(),
                handle: Some("@rustasync".into()),
                avatar_url: None,
                banner_url: None,
                subscriber_count_text: None,
                is_subscribed: true,
                has_new_content: false,
                is_live: false,
                updated_at: 100,
            },
        )
        .unwrap();
        let video = VideoSummary {
            id: "vid12345678".into(),
            channel_id: Some("UCabc123".into()),
            channel_title: Some("Rust, Async & More".into()),
            channel_avatar_url: None,
            title: "Tokio Internals".into(),
            thumbnail_url: None,
            duration_seconds: Some(900),
            duration_text: Some("15:00".into()),
            view_count_text: Some("50K views".into()),
            published_text: Some("2 days ago".into()),
            is_live: false,
            is_short: false,
            percent_watched: 60,
            is_ai_generated: false,
            ai_score: 0,
            ai_reasons: None,
            user_ai_report: -1,
            recommendation_reason: None,
            topic_cluster: None,
            updated_at: 100,
        };
        src.upsert_video_metadata(&video).unwrap();
        src.set_want_to_watch(&video, true).unwrap();
        src.set_local_rating(&acc.id, &video.id, "LIKE").unwrap();
        src.add_muted_topic("drama", None).unwrap();

        let exported = export_youtube_data(&src, Some(json!({ "hideAiVideos": true }))).unwrap();
        assert_eq!(exported.subscriptions.len(), 1);
        assert_eq!(exported.want_to_watch.len(), 1);
        assert_eq!(exported.ratings.len(), 1);
        assert_eq!(exported.muted_topics.len(), 1);

        let csv = export_subscriptions_csv(&src).unwrap();
        assert!(csv.contains("\"Rust, Async & More\""));

        let json_str = serde_json::to_string(&exported).unwrap();
        let dst = Database::open_in_memory().unwrap();
        let dst_acc = dst.create_local_account("Bob", None, None).unwrap();
        let summary = import_youtube_data_content(&dst, &json_str, "replace").unwrap();
        assert_eq!(summary.detected_format, "yt-rust-json");
        assert_eq!(summary.subscriptions_imported, 1);
        assert_eq!(summary.want_to_watch_imported, 1);
        assert_eq!(summary.ratings_imported, 1);
        assert_eq!(summary.muted_topics_imported, 1);
        assert!(summary.preferences.is_some());
        assert_eq!(dst.load_local_subscriptions(&dst_acc.id).unwrap().len(), 1);
    }

    #[test]
    fn imports_takeout_subscriptions_csv_with_quoted_titles() {
        let db = Database::open_in_memory().unwrap();
        let acc = db.create_local_account("User", None, None).unwrap();
        let csv = "Channel Id,Channel Url,Channel Title\nUC111,https://youtube.com/channel/UC111,\"Veritasium, Science\"\nUC222,https://youtube.com/channel/UC222,3Blue1Brown\n";
        let summary = import_youtube_data_content(&db, csv, "merge").unwrap();
        assert_eq!(summary.detected_format, "takeout-subscriptions-csv");
        assert_eq!(summary.subscriptions_imported, 2);
        let subs = db.load_local_subscriptions(&acc.id).unwrap();
        assert_eq!(subs.len(), 2);
        assert!(subs.iter().any(|s| s.title == "Veritasium, Science"));
    }

    #[test]
    fn imports_takeout_watch_history_json() {
        let db = Database::open_in_memory().unwrap();
        let _acc = db.create_local_account("User", None, None).unwrap();
        let raw = r#"[
          {
            "header": "YouTube",
            "title": "Watched Building a Database in Rust",
            "titleUrl": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "subtitles": [{"name": "Systems Channel", "url": "https://www.youtube.com/channel/UCsys123"}],
            "time": "2026-12-27T10:00:00.000Z"
          }
        ]"#;
        let summary = import_youtube_data_content(&db, raw, "merge").unwrap();
        assert_eq!(summary.detected_format, "takeout-watch-history-json");
        assert_eq!(summary.watch_history_imported, 1);
        let hist = db.list_recent_watch_history(10).unwrap();
        assert_eq!(hist.len(), 1);
        assert_eq!(hist[0].title, "Building a Database in Rust");
        assert_eq!(hist[0].channel_id.as_deref(), Some("UCsys123"));
    }

    #[test]
    fn resets_local_account_data_while_preserving_account_and_other_accounts() {
        let db = Database::open_in_memory().unwrap();
        let alice = db.create_local_account("Alice", None, None).unwrap();
        let bob = db.create_local_account("Bob", None, None).unwrap();

        let ch = Channel {
            id: "UCreset1".into(),
            title: "Reset Test Channel".into(),
            handle: Some("@reset".into()),
            avatar_url: None,
            banner_url: None,
            subscriber_count_text: None,
            is_subscribed: true,
            is_live: false,
            has_new_content: false,
            updated_at: 100,
        };
        let video = VideoSummary {
            id: "vid_reset11".into(),
            title: "Reset Video".into(),
            channel_id: Some("UCreset1".into()),
            channel_title: Some("Reset Test Channel".into()),
            channel_avatar_url: None,
            thumbnail_url: None,
            duration_seconds: Some(120),
            duration_text: Some("2:00".into()),
            view_count_text: None,
            published_text: None,
            is_live: false,
            is_short: false,
            percent_watched: 50,
            is_ai_generated: true,
            ai_score: 90,
            ai_reasons: Some("user report".into()),
            user_ai_report: 1,
            recommendation_reason: None,
            topic_cluster: None,
            updated_at: 100,
        };

        // Populate Bob's data (should be preserved when resetting Alice).
        db.save_local_subscription(&bob.id, &ch).unwrap();
        db.set_local_rating(&bob.id, &video.id, "LIKE").unwrap();

        // Switch to Alice and populate her local data + globals + AI playlist.
        db.set_active_account_id(Some(&alice.id)).unwrap();
        db.save_local_subscription(&alice.id, &ch).unwrap();
        db.upsert_video_metadata(&video).unwrap();
        db.set_video_ai_eval(&video.id, true, 90, Some("user report"), 1)
            .unwrap();
        db.set_want_to_watch(&video, true).unwrap();
        db.set_local_rating(&alice.id, &video.id, "LIKE").unwrap();
        db.upsert_watch_progress(&WatchProgress {
            video_id: video.id.clone(),
            channel_id: Some("UCreset1".into()),
            watched_seconds: 30,
            duration_seconds: 120,
            percent: 25,
            is_watched: false,
            last_watched_at: 200,
            synced_to_google: false,
        })
        .unwrap();
        db.add_muted_topic("clickbait", None).unwrap();
        db.flag_channel_ai("UCreset1", "Reset Test Channel", true)
            .unwrap();
        db.set_meta("ai_playlists:UCreset1", "[]").unwrap();

        let summary = reset_local_account_data(&db).unwrap();
        assert_eq!(summary.account_id, alice.id);
        assert_eq!(summary.subscriptions_deleted, 1);
        assert_eq!(summary.watch_history_deleted, 1);
        assert_eq!(summary.want_to_watch_deleted, 1);
        assert_eq!(summary.ratings_deleted, 1);
        assert_eq!(summary.muted_topics_deleted, 1);
        assert_eq!(summary.flagged_ai_channels_deleted, 1);
        assert_eq!(summary.ai_overrides_cleared, 1);
        assert_eq!(summary.ai_playlists_deleted, 1);

        // Alice's account remains active; her local data is wiped.
        assert_eq!(db.active_account_scope(), alice.id);
        assert!(db.get_active_account().unwrap().is_some());
        assert!(db.load_local_subscriptions(&alice.id).unwrap().is_empty());
        assert!(db.list_all_watch_progress(&alice.id).unwrap().is_empty());
        assert!(db.list_want_to_watch(10).unwrap().is_empty());
        assert!(db.list_all_local_ratings(&alice.id).unwrap().is_empty());
        assert!(db.list_muted_topics().unwrap().is_empty());
        assert!(db.list_flagged_ai_channels().unwrap().is_empty());
        assert!(db.list_user_ai_overrides().unwrap().is_empty());
        assert!(db.get_meta("ai_playlists:UCreset1").unwrap().is_none());

        // Bob's scoped data stays untouched.
        assert_eq!(db.load_local_subscriptions(&bob.id).unwrap().len(), 1);
        assert_eq!(db.list_all_local_ratings(&bob.id).unwrap().len(), 1);
    }
}
