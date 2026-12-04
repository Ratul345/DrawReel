// Shared by the app and drawreel-cli.exe: making a starter project and remembering recent ones.
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};

pub const GUIDE: &str = include_str!("../../ai/AGENTS.md");
const STARTER_PROJECT: &str = include_str!("../../ai/template/project.json");
const STARTER_SCENES: &str = include_str!("../../ai/template/scenes.js");

fn data_dir() -> PathBuf {
    let base = std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
    let dir = base.join("DrawReel");
    // the app had another name before: take its recent list along, once
    if !dir.exists() {
        let _ = fs::rename(base.join("GolpoStudio"), &dir);
    }
    dir
}

/// Newest first; only folders that still hold a project.
pub fn recent() -> Vec<PathBuf> {
    let mut list: Vec<String> = fs::read_to_string(data_dir().join("recent.json"))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default();
    // older versions only kept the last project
    if list.is_empty() {
        list.extend(fs::read_to_string(data_dir().join("last.txt")).ok().map(|t| t.trim().to_string()));
    }
    list.into_iter().map(PathBuf::from).filter(|p| p.join("project.json").is_file()).collect()
}

fn store(list: &[PathBuf]) {
    let _ = fs::create_dir_all(data_dir());
    let _ = fs::write(data_dir().join("recent.json"), json!(list).to_string());
}

pub fn remember(dir: &Path) {
    let mut list = recent();
    list.retain(|p| p != dir);
    list.insert(0, dir.to_path_buf());
    list.truncate(24);
    store(&list);
}

/// Takes a project off the recent list; its files are not touched.
pub fn forget(dir: &Path) {
    let mut list = recent();
    list.retain(|p| p != dir);
    store(&list);
    let _ = fs::remove_file(data_dir().join("last.txt"));
}

pub fn new_project(d: &Path, title: Option<&str>, format: Option<&str>) -> Result<Value, String> {
    let format = format.unwrap_or("9:16");
    if !["9:16", "16:9"].contains(&format) {
        return Err(format!("format must be 9:16 or 16:9, not {format}"));
    }
    let err = |e: std::io::Error| e.to_string();
    if d.join("project.json").exists() || d.join("scenes.js").exists() {
        return Err("that folder already has a project".into());
    }
    fs::create_dir_all(d.join("voices")).map_err(err)?;
    let mut p: Value = serde_json::from_str(STARTER_PROJECT).map_err(|e| e.to_string())?;
    let folder = d.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "video".into());
    p["name"] = json!(folder);
    p["format"] = json!(format);
    if let Some(t) = title {
        p["title"] = json!(t);
    }
    fs::write(d.join("project.json"), serde_json::to_string_pretty(&p).map_err(|e| e.to_string())?).map_err(err)?;
    fs::write(d.join("scenes.js"), STARTER_SCENES).map_err(err)?;
    if !d.join("AGENTS.md").exists() {
        fs::write(d.join("AGENTS.md"), GUIDE).map_err(err)?;
    }
    remember(d);
    Ok(json!({ "created": d, "files": ["project.json", "scenes.js", "AGENTS.md", "voices/"] }))
}
