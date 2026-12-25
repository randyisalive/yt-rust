use std::collections::VecDeque;
use std::io::Write;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use chrono::{TimeZone, Utc};
use serde::{Deserialize, Serialize};

use crate::cache::Database;
use crate::error::Result;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BandwidthCategory {
    Api,
    Media,
    Static,
    Embed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HourlyBandwidthBucket {
    pub hour_bucket: i64,
    pub hour_label: String,
    pub egress_bytes: u64,
    pub ingress_bytes: u64,
    pub upstream_rx_bytes: u64,
    pub upstream_tx_bytes: u64,
    pub requests: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BandwidthStats {
    pub started_at: i64,
    pub uptime_seconds: u64,
    pub requests_served: u64,
    pub session_egress_bytes: u64,
    pub session_ingress_bytes: u64,
    pub session_upstream_rx_bytes: u64,
    pub session_upstream_tx_bytes: u64,
    pub today_egress_bytes: u64,
    pub today_ingress_bytes: u64,
    pub today_upstream_rx_bytes: u64,
    pub today_upstream_tx_bytes: u64,
    pub all_time_egress_bytes: u64,
    pub all_time_ingress_bytes: u64,
    pub all_time_upstream_rx_bytes: u64,
    pub all_time_upstream_tx_bytes: u64,
    pub current_egress_bps: u64,
    pub current_upstream_bps: u64,
    pub peak_egress_bps: u64,
    pub api_bytes: u64,
    pub media_bytes: u64,
    pub static_bytes: u64,
    pub embed_bytes: u64,
    pub last_24_hours: Vec<HourlyBandwidthBucket>,
    pub log_file_path: Option<String>,
}

struct SecondSample {
    sec: i64,
    egress: u64,
    upstream: u64,
}

struct BandwidthInner {
    started_at: i64,
    egress_bytes: AtomicU64,
    ingress_bytes: AtomicU64,
    upstream_rx_bytes: AtomicU64,
    upstream_tx_bytes: AtomicU64,
    requests_served: AtomicU64,
    api_bytes: AtomicU64,
    media_bytes: AtomicU64,
    static_bytes: AtomicU64,
    embed_bytes: AtomicU64,
    // Deltas flushed atomically to SQLite hourly buckets
    flushed_egress: AtomicU64,
    flushed_ingress: AtomicU64,
    flushed_upstream_rx: AtomicU64,
    flushed_upstream_tx: AtomicU64,
    flushed_requests: AtomicU64,
    peak_egress_bps: AtomicU64,
    recent_samples: Mutex<VecDeque<SecondSample>>,
}

/// Lock-free atomic bandwidth tracker shared across the HTTP server, StreamProxy, and InnerTube.
/// Persists hourly rollups to SQLite WAL (`bandwidth_hourly`) and appends periodic `bandwidth.log` entries.
#[derive(Clone)]
pub struct BandwidthTracker {
    inner: Arc<BandwidthInner>,
}

impl Default for BandwidthTracker {
    fn default() -> Self {
        Self::new()
    }
}

impl BandwidthTracker {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(BandwidthInner {
                started_at: Utc::now().timestamp(),
                egress_bytes: AtomicU64::new(0),
                ingress_bytes: AtomicU64::new(0),
                upstream_rx_bytes: AtomicU64::new(0),
                upstream_tx_bytes: AtomicU64::new(0),
                requests_served: AtomicU64::new(0),
                api_bytes: AtomicU64::new(0),
                media_bytes: AtomicU64::new(0),
                static_bytes: AtomicU64::new(0),
                embed_bytes: AtomicU64::new(0),
                flushed_egress: AtomicU64::new(0),
                flushed_ingress: AtomicU64::new(0),
                flushed_upstream_rx: AtomicU64::new(0),
                flushed_upstream_tx: AtomicU64::new(0),
                flushed_requests: AtomicU64::new(0),
                peak_egress_bps: AtomicU64::new(0),
                recent_samples: Mutex::new(VecDeque::with_capacity(64)),
            }),
        }
    }

    pub fn record_request(&self) {
        self.inner.requests_served.fetch_add(1, Ordering::Relaxed);
    }

    pub fn record_ingress(&self, bytes: u64) {
        if bytes == 0 {
            return;
        }
        self.inner.ingress_bytes.fetch_add(bytes, Ordering::Relaxed);
    }

    pub fn record_egress(&self, bytes: u64, category: BandwidthCategory) {
        if bytes == 0 {
            return;
        }
        self.inner.egress_bytes.fetch_add(bytes, Ordering::Relaxed);
        match category {
            BandwidthCategory::Api => {
                self.inner.api_bytes.fetch_add(bytes, Ordering::Relaxed);
            }
            BandwidthCategory::Media => {
                self.inner.media_bytes.fetch_add(bytes, Ordering::Relaxed);
            }
            BandwidthCategory::Static => {
                self.inner.static_bytes.fetch_add(bytes, Ordering::Relaxed);
            }
            BandwidthCategory::Embed => {
                self.inner.embed_bytes.fetch_add(bytes, Ordering::Relaxed);
            }
        }
        self.record_sample(bytes, 0);
    }

    pub fn record_upstream(&self, rx_bytes: u64, tx_bytes: u64) {
        if rx_bytes > 0 {
            self.inner
                .upstream_rx_bytes
                .fetch_add(rx_bytes, Ordering::Relaxed);
            self.record_sample(0, rx_bytes);
        }
        if tx_bytes > 0 {
            self.inner
                .upstream_tx_bytes
                .fetch_add(tx_bytes, Ordering::Relaxed);
        }
    }

    fn record_sample(&self, egress: u64, upstream: u64) {
        let now_sec = Utc::now().timestamp();
        let mut current_sec_egress = egress;
        if let Ok(mut q) = self.inner.recent_samples.lock() {
            while let Some(front) = q.front() {
                if now_sec - front.sec > 60 {
                    q.pop_front();
                } else {
                    break;
                }
            }
            if let Some(back) = q.back_mut() {
                if back.sec == now_sec {
                    back.egress = back.egress.saturating_add(egress);
                    back.upstream = back.upstream.saturating_add(upstream);
                    current_sec_egress = back.egress;
                } else {
                    q.push_back(SecondSample {
                        sec: now_sec,
                        egress,
                        upstream,
                    });
                }
            } else {
                q.push_back(SecondSample {
                    sec: now_sec,
                    egress,
                    upstream,
                });
            }
        }
        self.inner
            .peak_egress_bps
            .fetch_max(current_sec_egress, Ordering::Relaxed);
    }

    /// Computes average bytes/sec over the most recent 5-second window.
    fn current_rates_bps(&self) -> (u64, u64) {
        let now_sec = Utc::now().timestamp();
        let mut egress_sum = 0u64;
        let mut upstream_sum = 0u64;
        if let Ok(q) = self.inner.recent_samples.lock() {
            for s in q.iter().rev() {
                if now_sec - s.sec <= 5 {
                    egress_sum = egress_sum.saturating_add(s.egress);
                    upstream_sum = upstream_sum.saturating_add(s.upstream);
                } else {
                    break;
                }
            }
        }
        (egress_sum / 5, upstream_sum / 5)
    }

    /// Atomically flushes unflushed byte deltas into the current UTC hour bucket in SQLite.
    pub fn flush_to_db(&self, db: &Database) -> Result<()> {
        let egress = take_delta(&self.inner.egress_bytes, &self.inner.flushed_egress);
        let ingress = take_delta(&self.inner.ingress_bytes, &self.inner.flushed_ingress);
        let up_rx = take_delta(
            &self.inner.upstream_rx_bytes,
            &self.inner.flushed_upstream_rx,
        );
        let up_tx = take_delta(
            &self.inner.upstream_tx_bytes,
            &self.inner.flushed_upstream_tx,
        );
        let reqs = take_delta(&self.inner.requests_served, &self.inner.flushed_requests);

        if egress == 0 && ingress == 0 && up_rx == 0 && up_tx == 0 && reqs == 0 {
            return Ok(());
        }

        let hour_bucket = current_hour_bucket();
        db.add_bandwidth_delta(hour_bucket, egress, ingress, up_rx, up_tx, reqs)
    }

    pub fn snapshot(&self, db: &Database, log_dir: Option<&Path>) -> BandwidthStats {
        let _ = self.flush_to_db(db);
        let now = Utc::now();
        let now_ts = now.timestamp();
        let today_start_hour = now
            .date_naive()
            .and_hms_opt(0, 0, 0)
            .expect("valid midnight")
            .and_utc()
            .timestamp()
            / 3600;

        let (today_e, today_i, today_rx, today_tx, _) = db
            .query_bandwidth_totals(Some(today_start_hour))
            .unwrap_or((0, 0, 0, 0, 0));
        let (all_e, all_i, all_rx, all_tx, _) =
            db.query_bandwidth_totals(None).unwrap_or((0, 0, 0, 0, 0));

        let last_24_hours = build_24h_series(db, now_ts);
        let (current_egress_bps, current_upstream_bps) = self.current_rates_bps();

        BandwidthStats {
            started_at: self.inner.started_at,
            uptime_seconds: (now_ts - self.inner.started_at).max(0) as u64,
            requests_served: self.inner.requests_served.load(Ordering::Relaxed),
            session_egress_bytes: self.inner.egress_bytes.load(Ordering::Relaxed),
            session_ingress_bytes: self.inner.ingress_bytes.load(Ordering::Relaxed),
            session_upstream_rx_bytes: self.inner.upstream_rx_bytes.load(Ordering::Relaxed),
            session_upstream_tx_bytes: self.inner.upstream_tx_bytes.load(Ordering::Relaxed),
            today_egress_bytes: today_e,
            today_ingress_bytes: today_i,
            today_upstream_rx_bytes: today_rx,
            today_upstream_tx_bytes: today_tx,
            all_time_egress_bytes: all_e,
            all_time_ingress_bytes: all_i,
            all_time_upstream_rx_bytes: all_rx,
            all_time_upstream_tx_bytes: all_tx,
            current_egress_bps,
            current_upstream_bps,
            peak_egress_bps: self.inner.peak_egress_bps.load(Ordering::Relaxed),
            api_bytes: self.inner.api_bytes.load(Ordering::Relaxed),
            media_bytes: self.inner.media_bytes.load(Ordering::Relaxed),
            static_bytes: self.inner.static_bytes.load(Ordering::Relaxed),
            embed_bytes: self.inner.embed_bytes.load(Ordering::Relaxed),
            last_24_hours,
            log_file_path: log_dir.map(|d| d.join("bandwidth.log").display().to_string()),
        }
    }

    pub fn append_log(&self, db: &Database, log_dir: &Path, reason: &str) -> BandwidthStats {
        let snap = self.snapshot(db, Some(log_dir));
        if std::fs::create_dir_all(log_dir).is_ok() {
            let log_path = log_dir.join("bandwidth.log");
            if let Ok(mut file) = std::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(&log_path)
            {
                let _ = writeln!(
                    file,
                    "[{}] v{} ({}) | Req: {} | Rate: {} egress / {} upstream (peak {}) | Session: {} out / {} in / {} up-rx | Today: {} out / {} up-rx | All-Time: {} out / {} up-rx | Breakdown: api={} media={} embed={} static={}",
                    Utc::now().to_rfc3339(),
                    env!("CARGO_PKG_VERSION"),
                    reason,
                    snap.requests_served,
                    fmt_rate(snap.current_egress_bps),
                    fmt_rate(snap.current_upstream_bps),
                    fmt_rate(snap.peak_egress_bps),
                    fmt_bytes(snap.session_egress_bytes),
                    fmt_bytes(snap.session_ingress_bytes),
                    fmt_bytes(snap.session_upstream_rx_bytes),
                    fmt_bytes(snap.today_egress_bytes),
                    fmt_bytes(snap.today_upstream_rx_bytes),
                    fmt_bytes(snap.all_time_egress_bytes),
                    fmt_bytes(snap.all_time_upstream_rx_bytes),
                    fmt_bytes(snap.api_bytes),
                    fmt_bytes(snap.media_bytes),
                    fmt_bytes(snap.embed_bytes),
                    fmt_bytes(snap.static_bytes),
                );
            }
        }
        snap
    }

    pub fn reset(&self, db: &Database) -> Result<()> {
        for c in [
            &self.inner.egress_bytes,
            &self.inner.ingress_bytes,
            &self.inner.upstream_rx_bytes,
            &self.inner.upstream_tx_bytes,
            &self.inner.requests_served,
            &self.inner.api_bytes,
            &self.inner.media_bytes,
            &self.inner.static_bytes,
            &self.inner.embed_bytes,
            &self.inner.flushed_egress,
            &self.inner.flushed_ingress,
            &self.inner.flushed_upstream_rx,
            &self.inner.flushed_upstream_tx,
            &self.inner.flushed_requests,
            &self.inner.peak_egress_bps,
        ] {
            c.store(0, Ordering::Relaxed);
        }
        if let Ok(mut q) = self.inner.recent_samples.lock() {
            q.clear();
        }
        db.clear_bandwidth_history()
    }
}

pub fn current_hour_bucket() -> i64 {
    Utc::now().timestamp() / 3600
}

fn take_delta(total: &AtomicU64, flushed: &AtomicU64) -> u64 {
    let cur = total.load(Ordering::Relaxed);
    let prev = flushed.load(Ordering::Relaxed);
    if cur <= prev {
        return 0;
    }
    let delta = cur - prev;
    let _ = flushed.compare_exchange(prev, cur, Ordering::Relaxed, Ordering::Relaxed);
    delta
}

fn build_24h_series(db: &Database, now_ts: i64) -> Vec<HourlyBandwidthBucket> {
    let cur_hour = now_ts / 3600;
    let stored = db.query_bandwidth_hourly(24).unwrap_or_default();
    let by_hour: std::collections::HashMap<i64, HourlyBandwidthBucket> = stored
        .into_iter()
        .map(|b| (b.hour_bucket, b))
        .collect();

    let mut out = Vec::with_capacity(24);
    for offset in (0..24).rev() {
        let bucket = cur_hour - offset;
        if let Some(existing) = by_hour.get(&bucket) {
            out.push(existing.clone());
        } else {
            let label = Utc
                .timestamp_opt(bucket * 3600, 0)
                .single()
                .map(|dt| dt.format("%H:00").to_string())
                .unwrap_or_else(|| "00:00".to_string());
            out.push(HourlyBandwidthBucket {
                hour_bucket: bucket,
                hour_label: label,
                egress_bytes: 0,
                ingress_bytes: 0,
                upstream_rx_bytes: 0,
                upstream_tx_bytes: 0,
                requests: 0,
            });
        }
    }
    out
}

fn fmt_bytes(bytes: u64) -> String {
    if bytes < 1024 {
        format!("{bytes}B")
    } else if bytes < 1024 * 1024 {
        format!("{:.1}KB", bytes as f64 / 1024.0)
    } else if bytes < 1024 * 1024 * 1024 {
        format!("{:.2}MB", bytes as f64 / (1024.0 * 1024.0))
    } else {
        format!("{:.2}GB", bytes as f64 / (1024.0 * 1024.0 * 1024.0))
    }
}

fn fmt_rate(bps: u64) -> String {
    format!("{}/s", fmt_bytes(bps))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tracks_flushes_and_resets_bandwidth_stats() {
        let db = Database::open_in_memory().expect("in-memory db");
        let tracker = BandwidthTracker::new();

        tracker.record_request();
        tracker.record_request();
        tracker.record_ingress(1_500);
        tracker.record_egress(4_096, BandwidthCategory::Api);
        tracker.record_egress(512_000, BandwidthCategory::Media);
        tracker.record_upstream(600_000, 2_000);

        let snap = tracker.snapshot(&db, None);
        assert_eq!(snap.requests_served, 2);
        assert_eq!(snap.session_egress_bytes, 516_096);
        assert_eq!(snap.session_ingress_bytes, 1_500);
        assert_eq!(snap.session_upstream_rx_bytes, 600_000);
        assert_eq!(snap.api_bytes, 4_096);
        assert_eq!(snap.media_bytes, 512_000);
        assert_eq!(snap.all_time_egress_bytes, 516_096);
        assert_eq!(snap.last_24_hours.len(), 24);

        // Second snapshot must NOT double-count already-flushed deltas.
        let snap2 = tracker.snapshot(&db, None);
        assert_eq!(snap2.all_time_egress_bytes, 516_096);

        tracker.reset(&db).expect("reset");
        let snap3 = tracker.snapshot(&db, None);
        assert_eq!(snap3.session_egress_bytes, 0);
        assert_eq!(snap3.all_time_egress_bytes, 0);
    }
}
