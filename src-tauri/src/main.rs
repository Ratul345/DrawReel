// DrawReel: files and FFmpeg live here; drawing and sound mixing live in ../ui.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use base64::Engine;
use std::fs;
use std::io::Write;
use std::os::windows::process::CommandExt;
use std::path::{Component, Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Mutex;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{Manager, State};

#[path = "starter.rs"]
#[allow(dead_code)]
mod starter;

const NO_WINDOW: u32 = 0x0800_0000; // keep ffmpeg from opening a console

#[derive(Default)]
struct App {
    dir: Mutex<Option<PathBuf>>,
    export: Mutex<Option<(Child, ChildStdin)>>,
    dirty: std::sync::atomic::AtomicBool,
}

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn project_dir(app: &State<App>) -> Result<PathBuf, String> {
    app.dir.lock().map_err(err)?.clone().ok_or_else(|| "No project is open".into())
}

/// A path inside the open project; absolute paths and ".." are refused.
fn inside(app: &State<App>, rel: &str) -> Result<PathBuf, String> {
    let p = Path::new(rel);
    if p.components().any(|c| !matches!(c, Component::Normal(_) | Component::CurDir)) {
        return Err(format!("File outside the project: {rel}"));
    }
    Ok(project_dir(app)?.join(p))
}

fn out_dir(app: &State<App>) -> Result<PathBuf, String> {
    let d = project_dir(app)?.join("out");
    fs::create_dir_all(&d).map_err(err)?;
    Ok(d)
}

fn raw<'a>(req: &'a Request) -> Result<&'a [u8], String> {
    match req.body() {
        InvokeBody::Raw(b) => Ok(b),
        _ => Err("binary data expected".into()),
    }
}

/// Only a folder given at launch opens by itself; otherwise the app starts on its home screen.
#[tauri::command]
fn default_project() -> Option<String> {
    std::env::args().nth(1).filter(|a| Path::new(a).join("project.json").is_file())
}

#[tauri::command]
fn recent_projects() -> Vec<serde_json::Value> {
    starter::recent()
        .into_iter()
        .map(|dir| {
            let title = fs::read_to_string(dir.join("project.json"))
                .ok()
                .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
                .and_then(|p| p["title"].as_str().filter(|t| !t.is_empty()).map(str::to_string))
                .unwrap_or_else(|| dir.file_name().unwrap_or_default().to_string_lossy().into_owned());
            let cover = fs::read(dir.join("out").join("cover.jpg"))
                .ok()
                .map(|b| format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(b)));
            serde_json::json!({ "dir": dir, "title": title, "cover": cover })
        })
        .collect()
}

#[tauri::command]
fn forget_project(dir: String) {
    starter::forget(Path::new(&dir));
}

/// Where new projects go unless the user picks somewhere else.
#[tauri::command]
fn projects_folder(app: tauri::AppHandle) -> Result<String, String> {
    Ok(app.path().document_dir().map_err(err)?.join("DrawReel").to_string_lossy().into_owned())
}

#[tauri::command]
fn create_project(parent: String, name: String, format: Option<String>) -> Result<String, String> {
    let title = name.trim();
    let folder: String = title.chars().filter(|c| !c.is_control() && !r#"<>:"/\|?*"#.contains(*c)).collect();
    let folder = folder.trim_matches([' ', '.']);
    if folder.is_empty() {
        return Err("Give the project a name".into());
    }
    let dir = Path::new(&parent).join(folder);
    if dir.join("project.json").exists() || dir.join("scenes.js").exists() {
        return Err("A project with this name already exists".into());
    }
    starter::new_project(&dir, Some(title), format.as_deref())?;
    Ok(dir.to_string_lossy().into_owned())
}

#[tauri::command]
async fn pick_folder() -> Option<String> {
    rfd::AsyncFileDialog::new()
        .set_title("Choose a folder")
        .pick_folder()
        .await
        .map(|f| f.path().to_string_lossy().into_owned())
}

/// The job file drawreel-cli.exe passed with `--job`, if this is a hidden-window run.
fn job_file() -> Option<PathBuf> {
    let mut args = std::env::args_os().skip(1);
    (args.next()? == "--job").then(|| args.next().map(PathBuf::from)).flatten()
}

fn read_job() -> Option<serde_json::Value> {
    serde_json::from_str(&fs::read_to_string(job_file()?).ok()?).ok()
}

#[tauri::command]
fn job() -> Option<serde_json::Value> {
    read_job()
}

#[tauri::command]
fn job_done(app: tauri::AppHandle, result: String) -> Result<(), String> {
    let path = read_job().and_then(|j| j["result"].as_str().map(PathBuf::from)).ok_or("no job")?;
    fs::write(path, result).map_err(err)?;
    app.exit(0);
    Ok(())
}

/// Changes whenever someone else (an AI, an editor) rewrites the project's files.
#[tauri::command]
fn project_stamp(app: State<App>) -> Result<String, String> {
    let dir = project_dir(&app)?;
    Ok(["project.json", "scenes.js"]
        .iter()
        .map(|n| match fs::metadata(dir.join(n)).and_then(|m| Ok((m.modified()?, m.len()))) {
            Ok((time, len)) => format!("{:?}/{len};", time.duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_nanos()),
            Err(_) => "-;".into(),
        })
        .collect())
}

#[tauri::command]
fn ai_info() -> Result<serde_json::Value, String> {
    let exe = std::env::current_exe().map_err(err)?;
    Ok(serde_json::json!({ "cli": exe.with_file_name("drawreel-cli.exe") }))
}

/// The page says whether there are unsaved edits, so closing the window can ask first.
#[tauri::command]
fn set_dirty(app: State<App>, dirty: bool) {
    app.dirty.store(dirty, std::sync::atomic::Ordering::Relaxed);
}

#[tauri::command]
fn quit(app: tauri::AppHandle) {
    app.exit(0);
}

/// Saves a rendered picture into the project's out/ folder.
#[tauri::command]
fn save_image(app: State<App>, request: Request) -> Result<String, String> {
    let name = request.headers().get("x-name").and_then(|v| v.to_str().ok()).ok_or("no name")?;
    if !name.ends_with(".jpg") || !name.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c)) {
        return Err("bad image name".into());
    }
    let p = out_dir(&app)?.join(name);
    fs::write(&p, raw(&request)?).map_err(err)?;
    Ok(p.to_string_lossy().into_owned())
}

/// Keeps a copy of a chosen sound inside the project; returns its path relative to the project.
#[tauri::command]
fn add_voice(app: State<App>, request: Request) -> Result<String, String> {
    let ext = request.headers().get("x-ext").and_then(|v| v.to_str().ok()).ok_or("no extension")?;
    if !["mp3", "wav", "m4a", "ogg"].contains(&ext) {
        return Err("bad sound file".into());
    }
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(err)?.as_millis();
    let rel = format!("voices/voice_{stamp}.{ext}");
    let path = inside(&app, &rel)?;
    fs::create_dir_all(path.parent().ok_or("no folder")?).map_err(err)?;
    fs::write(path, raw(&request)?).map_err(err)?;
    Ok(rel)
}

#[tauri::command]
fn open_project(app: State<App>, dir: String) -> Result<String, String> {
    let d = PathBuf::from(&dir);
    let json = fs::read_to_string(d.join("project.json")).map_err(|_| "There is no project.json in this folder".to_string())?;
    *app.dir.lock().map_err(err)? = Some(d);
    // a hidden job must not change what the user sees on the home screen
    if job_file().is_none() {
        starter::remember(Path::new(&dir));
    }
    Ok(json)
}

#[tauri::command]
fn read_file(app: State<App>, rel: String) -> Result<Response, String> {
    let p = inside(&app, &rel)?;
    fs::read(&p).map(Response::new).map_err(|e| format!("{rel}: {e}"))
}

/// Writes project.json; the very first original is kept as project.backup.json.
#[tauri::command]
fn save_project(app: State<App>, json: String) -> Result<(), String> {
    serde_json::from_str::<serde_json::Value>(&json).map_err(err)?;
    let p = inside(&app, "project.json")?;
    let backup = inside(&app, "project.backup.json")?;
    if p.exists() && !backup.exists() {
        fs::copy(&p, backup).map_err(err)?;
    }
    fs::write(p, json).map_err(err)
}

#[tauri::command]
fn save_thumb(app: State<App>, request: Request) -> Result<String, String> {
    let p = out_dir(&app)?.join("thumbnail.jpg");
    fs::write(&p, raw(&request)?).map_err(err)?;
    Ok(p.to_string_lossy().into_owned())
}

#[tauri::command]
fn export_audio(app: State<App>, request: Request) -> Result<(), String> {
    fs::write(out_dir(&app)?.join("studio_mix.wav"), raw(&request)?).map_err(err)
}

#[tauri::command]
fn export_begin(app: State<App>, fps: u32) -> Result<(), String> {
    if !(1..=60).contains(&fps) {
        return Err("Wrong fps".into());
    }
    let video = out_dir(&app)?.join("studio_video.mp4");
    let log = fs::File::create(out_dir(&app)?.join("studio_ffmpeg.log")).map_err(err)?;
    let mut child = Command::new("ffmpeg")
        .args(["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", &fps.to_string()])
        .args(["-c:v", "mjpeg", "-i", "-", "-c:v", "libx264", "-crf", "19", "-preset", "veryfast", "-pix_fmt", "yuv420p"])
        .arg(&video)
        .stdin(Stdio::piped())
        .stderr(log)
        .creation_flags(NO_WINDOW)
        .spawn()
        .map_err(|e| format!("FFmpeg did not start: {e}"))?;
    let stdin = child.stdin.take().ok_or("ffmpeg stdin")?;
    *app.export.lock().map_err(err)? = Some((child, stdin));
    Ok(())
}

#[tauri::command]
fn export_frame(app: State<App>, request: Request) -> Result<(), String> {
    let mut guard = app.export.lock().map_err(err)?;
    let (_, stdin) = guard.as_mut().ok_or("The export has not started")?;
    stdin.write_all(raw(&request)?).map_err(|e| format!("FFmpeg stopped: {e}"))
}

#[tauri::command]
fn export_cancel(app: State<App>) -> Result<(), String> {
    if let Some((mut child, stdin)) = app.export.lock().map_err(err)?.take() {
        drop(stdin);
        let _ = child.kill();
        let _ = child.wait();
    }
    Ok(())
}

/// Closes the video stream, adds the mixed audio at -14 LUFS, returns the MP4 path.
#[tauri::command]
async fn export_end(app: State<'_, App>, name: String) -> Result<String, String> {
    let (mut child, stdin) = app.export.lock().map_err(err)?.take().ok_or("The export has not started")?;
    drop(stdin);
    if !child.wait().map_err(err)?.success() {
        return Err("Making the video failed (see out/studio_ffmpeg.log)".into());
    }
    let out = out_dir(&app)?;
    let safe: String = name.chars().filter(|c| c.is_alphanumeric() || "-_".contains(*c)).collect();
    let final_path = out.join(format!("{}_studio.mp4", if safe.is_empty() { "video" } else { &safe }));
    let status = Command::new("ffmpeg")
        .args(["-y", "-loglevel", "error", "-i"])
        .arg(out.join("studio_video.mp4"))
        .arg("-i")
        .arg(out.join("studio_mix.wav"))
        .args(["-map", "0:v", "-map", "1:a", "-c:v", "copy"])
        .args(["-af", "acompressor=threshold=0.15:ratio=3:attack=5:release=150,loudnorm=I=-14:TP=-2:LRA=9,alimiter=limit=0.78:level=false"])
        .args(["-c:a", "aac", "-b:a", "192k", "-ar", "44100", "-ac", "2", "-shortest", "-movflags", "+faststart"])
        .arg(&final_path)
        .creation_flags(NO_WINDOW)
        .status()
        .map_err(err)?;
    if !status.success() {
        return Err("Adding the audio failed".into());
    }
    let _ = fs::remove_file(out.join("studio_video.mp4"));
    Ok(final_path.to_string_lossy().into_owned())
}

#[tauri::command]
fn reveal(path: String) -> Result<(), String> {
    if !Path::new(&path).is_file() {
        return Err("The file does not exist".into());
    }
    Command::new("explorer").raw_arg(format!("/select,\"{path}\"")).spawn().map(|_| ()).map_err(err)
}

fn main() {
    tauri::Builder::default()
        .manage(App::default())
        .setup(|app| {
            if job_file().is_none() {
                if let Some(window) = app.get_webview_window("main") {
                    window.show()?;
                    window.maximize()?;
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                // only held back while there is something to lose, so a broken page can still be closed
                if window.state::<App>().dirty.load(std::sync::atomic::Ordering::Relaxed) {
                    api.prevent_close();
                    if let Some(view) = window.app_handle().get_webview_window("main") {
                        let _ = view.eval("leaveApp().catch(fail)");
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            default_project, recent_projects, forget_project, projects_folder, create_project, pick_folder, open_project, read_file, save_project, save_thumb,
            export_audio, export_begin, export_frame, export_cancel, export_end, reveal,
            job, job_done, project_stamp, ai_info, save_image, add_voice, quit, set_dirty
        ])
        .run(tauri::generate_context!())
        .expect("DrawReel could not start");
}
