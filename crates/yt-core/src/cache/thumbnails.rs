use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThumbnailCacheStats {
    pub directory: String,
    pub file_count: u64,
    pub total_bytes: u64,
    pub max_bytes: u64,
}

/// Disk-backed thumbnail LRU cache manager (keeps WebView RAM low).
#[derive(Clone)]
pub struct ThumbnailCache {
    dir: PathBuf,
    max_bytes: u64,
}

impl ThumbnailCache {
    pub fn new(dir: impl AsRef<Path>, max_bytes: u64) -> Self {
        let dir = dir.as_ref().to_path_buf();
        let _ = std::fs::create_dir_all(&dir);
        Self { dir, max_bytes }
    }

    pub fn stats(&self) -> ThumbnailCacheStats {
        let mut file_count = 0u64;
        let mut total_bytes = 0u64;
        if let Ok(entries) = std::fs::read_dir(&self.dir) {
            for entry in entries.flatten() {
                if let Ok(meta) = entry.metadata() {
                    if meta.is_file() {
                        file_count += 1;
                        total_bytes += meta.len();
                    }
                }
            }
        }
        ThumbnailCacheStats {
            directory: self.dir.display().to_string(),
            file_count,
            total_bytes,
            max_bytes: self.max_bytes,
        }
    }

    /// Stores image bytes under a deterministic SHA-1 hashed filename and prunes if over limit.
    pub fn put(&self, key: &str, bytes: &[u8]) -> std::io::Result<PathBuf> {
        use sha1::{Digest, Sha1};
        std::fs::create_dir_all(&self.dir)?;
        let mut hasher = Sha1::new();
        hasher.update(key.as_bytes());
        let name = format!("{}.img", hex::encode(hasher.finalize()));
        let path = self.dir.join(name);
        std::fs::write(&path, bytes)?;
        self.prune_if_needed();
        Ok(path)
    }

    pub fn prune_if_needed(&self) {
        let Ok(entries) = std::fs::read_dir(&self.dir) else {
            return;
        };
        let mut files: Vec<(PathBuf, u64, std::time::SystemTime)> = entries
            .flatten()
            .filter_map(|e| {
                let meta = e.metadata().ok()?;
                if !meta.is_file() {
                    return None;
                }
                Some((
                    e.path(),
                    meta.len(),
                    meta.modified().unwrap_or(std::time::UNIX_EPOCH),
                ))
            })
            .collect();

        let mut total: u64 = files.iter().map(|(_, len, _)| *len).sum();
        if total <= self.max_bytes {
            return;
        }

        // Evict oldest modified thumbnails first.
        files.sort_by_key(|(_, _, modified)| *modified);
        for (path, len, _) in files {
            if total <= self.max_bytes {
                break;
            }
            if std::fs::remove_file(&path).is_ok() {
                total = total.saturating_sub(len);
            }
        }
    }
}
