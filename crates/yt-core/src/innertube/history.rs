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
        let payload = self.browse(session, "FEhistory", continuation).await?;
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
