use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use moka::future::Cache;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheStats {
    pub feed_entries: u64,
    pub player_entries: u64,
    pub hits: u64,
    pub misses: u64,
    pub hit_rate_percent: f64,
}

/// L1 in-memory async cache powered by `moka`.
/// Replaces external daemons like Redis with nanosecond in-process lookups.
#[derive(Clone)]
pub struct MemoryCache {
    feeds: Cache<String, String>,
    players: Cache<String, String>,
    hits: Arc<AtomicU64>,
    misses: Arc<AtomicU64>,
}

impl Default for MemoryCache {
    fn default() -> Self {
        Self::new()
    }
}

impl MemoryCache {
    pub fn new() -> Self {
        let feeds = Cache::builder()
            .max_capacity(256)
            .time_to_live(Duration::from_secs(120))
            .build();

        let players = Cache::builder()
            .max_capacity(64)
            .time_to_live(Duration::from_secs(60 * 30))
            .build();

        Self {
            feeds,
            players,
            hits: Arc::new(AtomicU64::new(0)),
            misses: Arc::new(AtomicU64::new(0)),
        }
    }

    pub async fn get_feed_json(&self, key: &str) -> Option<String> {
        match self.feeds.get(key).await {
            Some(val) => {
                self.hits.fetch_add(1, Ordering::Relaxed);
                Some(val)
            }
            None => {
                self.misses.fetch_add(1, Ordering::Relaxed);
                None
            }
        }
    }

    pub async fn insert_feed_json(&self, key: String, value: String) {
        self.feeds.insert(key, value).await;
    }

    pub async fn get_player_json(&self, video_id: &str) -> Option<String> {
        match self.players.get(video_id).await {
            Some(val) => {
                self.hits.fetch_add(1, Ordering::Relaxed);
                Some(val)
            }
            None => {
                self.misses.fetch_add(1, Ordering::Relaxed);
                None
            }
        }
    }

    pub async fn insert_player_json(&self, video_id: String, value: String) {
        self.players.insert(video_id, value).await;
    }

    pub fn clear(&self) {
        self.feeds.invalidate_all();
        self.players.invalidate_all();
    }

    pub async fn stats(&self) -> CacheStats {
        self.feeds.run_pending_tasks().await;
        self.players.run_pending_tasks().await;

        let hits = self.hits.load(Ordering::Relaxed);
        let misses = self.misses.load(Ordering::Relaxed);
        let total = hits + misses;
        let hit_rate_percent = if total == 0 {
            0.0
        } else {
            ((hits as f64 / total as f64) * 1000.0).round() / 10.0
        };

        CacheStats {
            feed_entries: self.feeds.entry_count(),
            player_entries: self.players.entry_count(),
            hits,
            misses,
            hit_rate_percent,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn tracks_hits_and_misses() {
        let cache = MemoryCache::new();
        assert!(cache.get_feed_json("home").await.is_none());
        cache
            .insert_feed_json("home".into(), "{\"items\":[]}".into())
            .await;
        assert!(cache.get_feed_json("home").await.is_some());

        let stats = cache.stats().await;
        assert_eq!(stats.hits, 1);
        assert_eq!(stats.misses, 1);
        assert_eq!(stats.feed_entries, 1);
        assert_eq!(stats.hit_rate_percent, 50.0);
    }
}
