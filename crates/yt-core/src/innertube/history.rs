use serde::{Deserialize, Serialize};
use serde_json::Value;
use tracing::info;

use crate::auth::session::GoogleSession;
use crate::error::Result;
use crate::innertube::client::InnerTubeClient;
use crate::innertube::parser::{extract_continuation, extract_text, parse_video_renderer};
use crate::models::VideoSummary;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryGroup {
    pub label: String,
    pub videos: Vec<VideoSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryPage {
    pub groups: Vec<HistoryGroup>,
    pub continuation: Option<String>,
}

impl InnerTubeClient {
    /// Fetches authenticated Google Account Watch History (`FEhistory`) grouped by date label.
    pub async fn fetch_history(
        &self,
        session: &GoogleSession,
        continuation: Option<&str>,
    ) -> Result<HistoryPage> {
        let payload = self.browse(Some(session), "FEhistory", continuation).await?;
        let groups = parse_history_groups(&payload);
        let next_cont = extract_continuation(&payload);
        let total: usize = groups.iter().map(|g| g.videos.len()).sum();
        info!(groups = groups.len(), total, "Fetched account watch history");

        Ok(HistoryPage {
            groups,
            continuation: next_cont,
        })
    }
}

pub fn parse_history_groups(payload: &Value) -> Vec<HistoryGroup> {
    let mut groups: Vec<HistoryGroup> = Vec::new();
    let sections = payload
        .pointer("/contents/twoColumnBrowseResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/contents")
        .or_else(|| payload.pointer("/onResponseReceivedActions/0/appendContinuationItemsAction/continuationItems"))
        .and_then(|v| v.as_array());

    let Some(sections) = sections else {
        return groups;
    };

    for section in sections {
        let Some(isr) = section.get("itemSectionRenderer") else {
            continue;
        };
        let label = extract_text(isr.pointer("/header/itemSectionHeaderRenderer/title"))
            .unwrap_or_else(|| "Recent".to_string());

        let mut videos = Vec::new();
        if let Some(items) = isr.get("contents").and_then(|v| v.as_array()) {
            for item in items {
                if let Some(vr) = item
                    .get("videoRenderer")
                    .or_else(|| item.get("compactVideoRenderer"))
                {
                    if let Some(v) = parse_video_renderer(vr) {
                        videos.push(v);
                    }
                } else if let Some(lockup) = item.get("lockupViewModel") {
                    if let Some(v) = crate::innertube::parser::parse_lockup_view_model(lockup) {
                        videos.push(v);
                    }
                }
            }
        }

        if !videos.is_empty() {
            groups.push(HistoryGroup { label, videos });
        }
    }

    groups
}

/// Groups local account watch history videos into YouTube-style date buckets
/// (`Today`, `Yesterday`, `This Week`, `Earlier`) using `video.updated_at` (`last_watched_at`).
pub fn group_local_watch_history(videos: Vec<VideoSummary>) -> Vec<HistoryGroup> {
    if videos.is_empty() {
        return Vec::new();
    }
    let now = chrono::Utc::now();
    let today_start = now
        .date_naive()
        .and_hms_opt(0, 0, 0)
        .expect("valid midnight")
        .and_utc()
        .timestamp();
    let yesterday_start = today_start - 86_400;
    let week_start = today_start - 6 * 86_400;

    let mut today = Vec::new();
    let mut yesterday = Vec::new();
    let mut this_week = Vec::new();
    let mut earlier = Vec::new();

    for v in videos {
        if v.updated_at >= today_start {
            today.push(v);
        } else if v.updated_at >= yesterday_start {
            yesterday.push(v);
        } else if v.updated_at >= week_start {
            this_week.push(v);
        } else {
            earlier.push(v);
        }
    }

    let mut groups = Vec::new();
    if !today.is_empty() {
        groups.push(HistoryGroup {
            label: "Today".to_string(),
            videos: today,
        });
    }
    if !yesterday.is_empty() {
        groups.push(HistoryGroup {
            label: "Yesterday".to_string(),
            videos: yesterday,
        });
    }
    if !this_week.is_empty() {
        groups.push(HistoryGroup {
            label: "This Week".to_string(),
            videos: this_week,
        });
    }
    if !earlier.is_empty() {
        groups.push(HistoryGroup {
            label: "Earlier".to_string(),
            videos: earlier,
        });
    }
    groups
}
