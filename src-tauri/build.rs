use std::collections::BTreeMap;
use std::path::Path;
use std::process::Command;

fn classify_language(path: &Path) -> Option<(&'static str, &'static str)> {
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("");
    match ext.to_ascii_lowercase().as_str() {
        "rs" => Some(("Rust", "#dea584")),
        "ts" | "tsx" => Some(("TypeScript", "#3178c6")),
        "js" | "jsx" | "mjs" | "cjs" => Some(("JavaScript", "#f1e05a")),
        "css" => Some(("CSS", "#a855f7")),
        "html" => Some(("HTML", "#e34c26")),
        "json" => Some(("JSON", "#22c55e")),
        "toml" => Some(("TOML", "#9c4221")),
        "yml" | "yaml" => Some(("YAML", "#cb171e")),
        "sh" | "bash" => Some(("Shell", "#89e051")),
        "md" => Some(("Markdown", "#60a5fa")),
        _ => None,
    }
}

fn should_skip_dir(name: &str) -> bool {
    matches!(
        name,
        ".git" | "node_modules" | "target" | "dist" | "gen" | "icons" | ".vscode" | ".idea"
    )
}

fn should_skip_file(name: &str) -> bool {
    matches!(name, "package-lock.json" | "Cargo.lock")
}

fn walk_dir(dir: &Path, acc: &mut BTreeMap<&'static str, (&'static str, u64, u64, u64)>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let file_name = entry.file_name();
        let name = file_name.to_string_lossy();
        if path.is_dir() {
            if !should_skip_dir(&name) {
                walk_dir(&path, acc);
            }
            continue;
        }
        if should_skip_file(&name) {
            continue;
        }
        let Some((lang, color)) = classify_language(&path) else {
            continue;
        };
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        let bytes = meta.len();
        let lines = std::fs::read_to_string(&path)
            .map(|t| t.lines().count() as u64)
            .unwrap_or(0);
        let slot = acc.entry(lang).or_insert((color, 0, 0, 0));
        slot.1 += 1;
        slot.2 += lines;
        slot.3 += bytes;
    }
}

fn write_code_stats_snapshot() {
    let manifest_dir = std::env::var("CARGO_MANIFEST_DIR").unwrap_or_else(|_| ".".to_string());
    let root = Path::new(&manifest_dir)
        .parent()
        .unwrap_or_else(|| Path::new("."));

    let mut acc: BTreeMap<&'static str, (&'static str, u64, u64, u64)> = BTreeMap::new();
    walk_dir(root, &mut acc);

    let total_files: u64 = acc.values().map(|v| v.1).sum();
    let total_lines: u64 = acc.values().map(|v| v.2).sum();
    let total_bytes: u64 = acc.values().map(|v| v.3).sum();

    let mut langs: Vec<(&'static str, &'static str, u64, u64, u64)> = acc
        .into_iter()
        .map(|(n, (c, f, l, b))| (n, c, f, l, b))
        .collect();
    langs.sort_by_key(|item| std::cmp::Reverse(item.3));

    let lang_json: Vec<String> = langs
        .into_iter()
        .map(|(name, color, files, lines, bytes)| {
            let pct = if total_lines == 0 {
                0.0
            } else {
                ((lines as f64 / total_lines as f64) * 1000.0).round() / 10.0
            };
            format!(
                r#"{{"name":"{name}","color":"{color}","files":{files},"lines":{lines},"bytes":{bytes},"percent":{pct:.1}}}"#
            )
        })
        .collect();

    let snapshot = format!(
        r#"{{"totalFiles":{total_files},"totalLines":{total_lines},"totalBytes":{total_bytes},"languages":[{}],"scannedRoot":"embedded-build-snapshot"}}"#,
        lang_json.join(",")
    );

    let out_dir = std::env::var("OUT_DIR").expect("OUT_DIR missing");
    let out_path = Path::new(&out_dir).join("code_stats_snapshot.json");
    let _ = std::fs::write(out_path, snapshot);
}

fn main() {
    let git_sha = Command::new("git")
        .args(["rev-parse", "--short=7", "HEAD"])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "dev".to_string());

    let profile = std::env::var("PROFILE").unwrap_or_else(|_| "unknown".to_string());
    let target = std::env::var("TARGET").unwrap_or_else(|_| "unknown".to_string());
    let build_date = chrono::Utc::now().format("%Y-%m-%d %H:%M UTC").to_string();

    println!("cargo:rustc-env=YT_GIT_SHA={git_sha}");
    println!("cargo:rustc-env=YT_BUILD_PROFILE={profile}");
    println!("cargo:rustc-env=YT_TARGET={target}");
    println!("cargo:rustc-env=YT_BUILD_DATE={build_date}");

    write_code_stats_snapshot();

    println!("cargo:rerun-if-changed=../.git/HEAD");
    println!("cargo:rerun-if-changed=build.rs");

    tauri_build::build();
}
