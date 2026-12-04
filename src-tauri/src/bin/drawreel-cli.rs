// `drawreel-cli`: the command line and MCP server that let any AI agent make and edit videos.
// Files are handled here; anything that needs drawing is run by DrawReel.exe with a hidden window.

use base64::Engine;
use serde_json::{json, Value};
use std::fs;
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

#[path = "../starter.rs"]
#[allow(dead_code)]
mod starter;
use starter::GUIDE;

const USAGE: &str = "drawreel-cli - make and edit DrawReel videos from the command line
  drawreel-cli guide                       how projects work (read this first)
  drawreel-cli new <dir> [title] [format]  create a starter project (9:16 or 16:9)
  drawreel-cli projects                    the user's recent projects
  drawreel-cli check <dir>                 find mistakes in project.json and scenes.js
  drawreel-cli sheet <dir>                 one image with a frame of every scene (out/sheet.jpg)
  drawreel-cli frame <dir> <sec> [sec...]  render frames (out/frame_<sec>.jpg)
  drawreel-cli thumbnail <dir> <sec> [text] save out/thumbnail.jpg
  drawreel-cli export <dir>                render the MP4
  drawreel-cli speech <dir>                spoken spans of the voice file, for subtitle timing
  drawreel-cli open <dir>                  open the project in the app
  drawreel-cli mcp                         run as an MCP server on stdin/stdout";

type Result<T> = std::result::Result<T, String>;
fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn absolute(dir: &str) -> Result<PathBuf> {
    if dir.trim().is_empty() {
        return Err("project folder is missing".into());
    }
    std::path::absolute(dir).map_err(err)
}

fn project(dir: &str) -> Result<PathBuf> {
    let d = absolute(dir)?;
    if !d.join("project.json").is_file() {
        return Err(format!("no project.json in {}", d.display()));
    }
    Ok(d)
}

fn app_exe() -> Result<PathBuf> {
    let here = std::env::current_exe().map_err(err)?;
    let folder = here.parent().ok_or("no parent folder")?;
    ["DrawReel.exe", "drawreel.exe"]
        .iter()
        .map(|n| folder.join(n))
        .find(|p| p.is_file())
        .ok_or_else(|| format!("DrawReel.exe is not next to {}", here.display()))
}

/// Runs one job in a hidden app window and returns what it reports.
fn job(dir: &Path, mut job: Value, limit: Duration) -> Result<Value> {
    let stamp = std::time::UNIX_EPOCH.elapsed().map_err(err)?.as_nanos();
    let base = std::env::temp_dir().join(format!("drawreel_{}_{stamp}", std::process::id()));
    let (file, result) = (base.with_extension("job.json"), base.with_extension("result.json"));
    job["dir"] = json!(dir);
    job["result"] = json!(result);
    fs::write(&file, job.to_string()).map_err(err)?;
    let mut child = Command::new(app_exe()?)
        .arg("--job")
        .arg(&file)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(err)?;
    let began = Instant::now();
    while child.try_wait().map_err(err)?.is_none() {
        if began.elapsed() > limit {
            let _ = child.kill();
            let _ = fs::remove_file(&file);
            return Err("the app did not finish in time".into());
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    let text = fs::read_to_string(&result);
    let _ = fs::remove_file(&file);
    let _ = fs::remove_file(&result);
    let value: Value = serde_json::from_str(&text.map_err(|_| "the app closed without a result".to_string())?).map_err(err)?;
    match value.get("error").and_then(Value::as_str) {
        Some(e) => Err(e.to_string()),
        None => Ok(value),
    }
}

fn minutes(n: u64) -> Duration {
    Duration::from_secs(n * 60)
}

fn new_project(dir: &str, title: Option<&str>, format: Option<&str>) -> Result<Value> {
    starter::new_project(&absolute(dir)?, title, format)
}

/// Voiced spans of the narration, found by FFmpeg's silence detector.
fn speech(dir: &Path) -> Result<Value> {
    let p: Value = serde_json::from_str(&fs::read_to_string(dir.join("project.json")).map_err(err)?).map_err(err)?;
    let rel = p["voice"].as_str().filter(|s| !s.is_empty()).ok_or("project.json has no voice file")?;
    let voice = dir.join(rel);
    if !voice.is_file() {
        return Err(format!("voice file not found: {rel}"));
    }
    let out = Command::new("ffmpeg")
        .args(["-hide_banner", "-i"])
        .arg(&voice)
        .args(["-af", "silencedetect=noise=-35dB:d=0.25", "-f", "null", "-"])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| format!("FFmpeg did not start: {e}"))?;
    let log = String::from_utf8_lossy(&out.stderr);
    let number = |line: &str, key: &str| line.split(key).nth(1).and_then(|r| r.split_whitespace().next()).and_then(|n| n.parse::<f64>().ok());
    let duration = log.lines().find_map(|l| l.trim().strip_prefix("Duration: ")).and_then(|l| {
        let mut parts = l.split(',').next()?.split(':').map(|x| x.parse::<f64>().ok());
        Some(parts.next()?? * 3600.0 + parts.next()?? * 60.0 + parts.next()??)
    }).ok_or("could not read the voice file")?;
    let mut spans = vec![];
    let mut from = 0.0;
    let mut silent = false;
    let round = |x: f64| (x * 100.0).round() / 100.0;
    for line in log.lines() {
        if let Some(s) = number(line, "silence_start: ") {
            if s - from > 0.2 {
                spans.push(json!([round(from), round(s)]));
            }
            silent = true;
        }
        if let Some(e) = number(line, "silence_end: ") {
            from = e;
            silent = false;
        }
    }
    if !silent && duration - from > 0.2 {
        spans.push(json!([round(from), round(duration)]));
    }
    Ok(json!({ "duration": round(duration), "speech": spans }))
}

fn open_app(dir: &Path) -> Result<Value> {
    Command::new(app_exe()?)
        .arg(dir)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(err)?;
    Ok(json!({ "opened": dir }))
}

fn seconds(list: &[String]) -> Result<Vec<f64>> {
    let at: Vec<f64> = list.iter().map(|s| s.parse().map_err(|_| format!("not a time in seconds: {s}"))).collect::<Result<_>>()?;
    if at.is_empty() {
        return Err("give at least one time in seconds".into());
    }
    Ok(at)
}

fn cli(args: &[String]) -> Result<Value> {
    let dir = args.get(1).map(String::as_str).unwrap_or("");
    match args[0].as_str() {
        "projects" => Ok(json!({ "projects": starter::recent() })),
        "new" => new_project(dir, args.get(2).map(String::as_str), args.get(3).map(String::as_str)),
        "check" => job(&project(dir)?, json!({ "action": "check" }), minutes(3)),
        "sheet" => job(&project(dir)?, json!({ "action": "sheet" }), minutes(3)),
        "frame" => job(&project(dir)?, json!({ "action": "frame", "at": seconds(&args[2.min(args.len())..])? }), minutes(3)),
        "thumbnail" => {
            let at = seconds(&args[2.min(args.len())..3.min(args.len())])?;
            job(&project(dir)?, json!({ "action": "thumbnail", "at": at, "title": args.get(3) }), minutes(3))
        }
        "export" => job(&project(dir)?, json!({ "action": "export" }), minutes(60)),
        "speech" => speech(&project(dir)?),
        "open" => open_app(&project(dir)?),
        other => Err(format!("unknown command: {other}\n{USAGE}")),
    }
}

// ---------- MCP ----------

/// What a client may assume about a tool, so it knows when to ask the user first.
fn tool(name: &str, description: &str, props: Value, required: &[&str]) -> Value {
    let (title, read_only, destructive) = match name {
        "guide" => ("Read the guide", true, false),
        "new_project" => ("Create a project", false, false),
        "list_projects" => ("List recent projects", true, false),
        "read_project" => ("Read a project", true, false),
        "write_project" => ("Write project files", false, true),
        "check" => ("Check for mistakes", true, false),
        "preview" => ("Preview frames", false, false),
        "speech_times" => ("Find speech times", true, false),
        "thumbnail" => ("Save thumbnail", false, false),
        "export" => ("Export MP4", false, false),
        _ => ("Open in DrawReel", false, false),
    };
    json!({ "name": name, "title": title, "description": description,
            "inputSchema": { "type": "object", "properties": props, "required": required, "additionalProperties": false },
            "annotations": { "title": title, "readOnlyHint": read_only, "destructiveHint": destructive, "openWorldHint": false } })
}

fn tools() -> Value {
    let dir = json!({ "type": "string", "description": "Full path of the project folder" });
    let only_dir = json!({ "dir": dir });
    json!([
        tool("guide", "How DrawReel projects work. Call this before making or editing a video.", json!({}), &[]),
        tool("new_project", "Create a starter video project in a new folder.", json!({ "dir": dir, "title": { "type": "string" }, "format": { "type": "string", "enum": ["9:16", "16:9"], "description": "9:16 tall (default) or 16:9 wide" } }), &["dir"]),
        tool("list_projects", "The user's recent project folders, newest first.", json!({}), &[]),
        tool("read_project", "Return project.json and scenes.js.", only_dir.clone(), &["dir"]),
        tool("write_project", "Replace project.json and/or scenes.js with the full new text.",
             json!({ "dir": dir, "project_json": { "type": "string" }, "scenes_js": { "type": "string" } }), &["dir"]),
        tool("check", "Find mistakes in the project. Run after every edit.", only_dir.clone(), &["dir"]),
        tool("preview", "Look at the video: frames at the given seconds, or a sheet of every scene when 'at' is omitted.",
             json!({ "dir": dir, "at": { "type": "array", "items": { "type": "number" }, "maxItems": 6 } }), &["dir"]),
        tool("speech_times", "Spoken spans of the voice file, for timing the subtitles.", only_dir.clone(), &["dir"]),
        tool("thumbnail", "Save out/thumbnail.jpg from one moment, with optional big text.",
             json!({ "dir": dir, "at": { "type": "number" }, "title": { "type": "string" } }), &["dir", "at"]),
        tool("export", "Render the final MP4. Takes a few minutes.", only_dir.clone(), &["dir"]),
        tool("open_in_app", "Show the project to the user in the DrawReel window.", only_dir, &["dir"]),
    ])
}

fn text(value: impl std::fmt::Display) -> Value {
    json!({ "type": "text", "text": value.to_string() })
}

fn image(path: &Path) -> Result<Value> {
    let data = base64::engine::general_purpose::STANDARD.encode(fs::read(path).map_err(err)?);
    Ok(json!({ "type": "image", "data": data, "mimeType": "image/jpeg" }))
}

fn call(name: &str, a: &Value) -> Result<Vec<Value>> {
    let dir = a["dir"].as_str().unwrap_or("");
    Ok(match name {
        "guide" => vec![text(GUIDE)],
        "list_projects" => vec![text(cli(&["projects".to_string()])?)],
        "new_project" => vec![text(new_project(dir, a["title"].as_str(), a["format"].as_str())?)],
        "read_project" => {
            let d = project(dir)?;
            let read = |n: &str| fs::read_to_string(d.join(n)).map_err(|e| format!("{n}: {e}"));
            vec![text(format!("--- project.json ---\n{}", read("project.json")?)), text(format!("--- scenes.js ---\n{}", read("scenes.js")?))]
        }
        "write_project" => {
            let d = project(dir)?;
            let mut written = vec![];
            for (key, file) in [("project_json", "project.json"), ("scenes_js", "scenes.js")] {
                if let Some(body) = a[key].as_str() {
                    if file == "project.json" {
                        serde_json::from_str::<Value>(body).map_err(|e| format!("project.json is not valid JSON: {e}"))?;
                    }
                    // keep the very first version so the user can always go back
                    let backup = d.join(format!("{file}.original"));
                    if d.join(file).exists() && !backup.exists() {
                        fs::copy(d.join(file), backup).map_err(err)?;
                    }
                    fs::write(d.join(file), body).map_err(err)?;
                    written.push(file);
                }
            }
            vec![text(json!({ "written": written }))]
        }
        "check" | "export" | "speech_times" | "open_in_app" => {
            let command = match name { "speech_times" => "speech", "open_in_app" => "open", other => other };
            vec![text(cli(&[command.to_string(), dir.to_string()])?)]
        }
        "preview" => {
            let at: Vec<f64> = a["at"].as_array().map(|v| v.iter().filter_map(Value::as_f64).take(6).collect()).unwrap_or_default();
            let request = if at.is_empty() { json!({ "action": "sheet" }) } else { json!({ "action": "frame", "at": at, "small": true }) };
            let r = job(&project(dir)?, request, minutes(3))?;
            let mut out = vec![text(&r)];
            for f in r["files"].as_array().into_iter().flatten().filter_map(Value::as_str) {
                out.push(image(Path::new(f))?);
            }
            out
        }
        "thumbnail" => {
            let at = a["at"].as_f64().ok_or("'at' must be a number of seconds")?;
            let r = job(&project(dir)?, json!({ "action": "thumbnail", "at": [at], "title": a["title"] }), minutes(3))?;
            let mut out = vec![text(&r)];
            for f in r["files"].as_array().into_iter().flatten().filter_map(Value::as_str) {
                out.push(image(Path::new(f))?);
            }
            out
        }
        other => return Err(format!("unknown tool: {other}")),
    })
}

const PROTOCOLS: [&str; 3] = ["2025-06-18", "2025-03-26", "2024-11-05"];
const INSTRUCTIONS: &str = "DrawReel makes short story videos from project.json and scenes.js. \
Call guide first. Then new_project or read_project, write_project, check until there are no errors, \
and preview to look at the pictures and fix drawing mistakes. Call export only when the user wants the final MP4. \
Never post or upload anything unless the user asks.";

fn send(message: Value) -> Result<()> {
    let mut out = std::io::stdout().lock();
    writeln!(out, "{message}").and_then(|_| out.flush()).map_err(err)
}

/// Runs a tool and, if the client asked for progress, says every few seconds that it is still working.
fn call_with_progress(params: &Value) -> Result<Vec<Value>> {
    let name = params["name"].as_str().unwrap_or("");
    let token = params["_meta"]["progressToken"].clone();
    if token.is_null() {
        return call(name, &params["arguments"]);
    }
    let (done, wait) = std::sync::mpsc::channel::<()>();
    let beat = std::thread::spawn(move || {
        let mut seconds = 0;
        while let Err(std::sync::mpsc::RecvTimeoutError::Timeout) = wait.recv_timeout(Duration::from_secs(5)) {
            seconds += 5;
            let _ = send(json!({ "jsonrpc": "2.0", "method": "notifications/progress",
                "params": { "progressToken": token, "progress": seconds, "message": format!("working, {seconds} s") } }));
        }
    });
    let result = call(name, &params["arguments"]);
    drop(done);
    let _ = beat.join();
    result
}

fn prompts() -> Value {
    json!([{ "name": "make_video", "title": "Make a story video", "description": "Plan, build and check a new video in DrawReel.",
             "arguments": [ { "name": "topic", "description": "What the video is about", "required": true },
                            { "name": "format", "description": "9:16 (default) or 16:9", "required": false } ] }])
}

fn prompt(params: &Value) -> Option<Value> {
    if params["name"].as_str()? != "make_video" {
        return None;
    }
    let a = &params["arguments"];
    let words = format!(
        "Make a {} story video in DrawReel about: {}. Read the guide tool first, create the project, write it, run check, \
         look at preview and fix the drawings. Ask me before export.",
        a["format"].as_str().unwrap_or("9:16"), a["topic"].as_str()?);
    Some(json!({ "messages": [ { "role": "user", "content": text(words) } ] }))
}

fn mcp() -> Result<()> {
    for line in std::io::stdin().lock().lines() {
        let line = line.map_err(err)?;
        if line.trim().is_empty() {
            continue;
        }
        let reply = match serde_json::from_str::<Value>(&line) {
            Err(_) => Some(json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32700, "message": "parse error" } })),
            Ok(msg) => msg.get("id").cloned().map(|id| {
                let params = &msg["params"];
                let result = match msg["method"].as_str().unwrap_or("") {
                    "initialize" => Some(json!({
                        "protocolVersion": params["protocolVersion"].as_str().filter(|v| PROTOCOLS.contains(v)).unwrap_or(PROTOCOLS[0]),
                        "capabilities": { "tools": {}, "prompts": {} },
                        "serverInfo": { "name": "drawreel", "title": "DrawReel", "version": env!("CARGO_PKG_VERSION") },
                        "instructions": INSTRUCTIONS })),
                    "ping" => Some(json!({})),
                    "tools/list" => Some(json!({ "tools": tools() })),
                    "prompts/list" => Some(json!({ "prompts": prompts() })),
                    "prompts/get" => prompt(params),
                    "tools/call" => Some(match call_with_progress(params) {
                        Ok(content) => json!({ "content": content }),
                        Err(e) => json!({ "content": [text(e)], "isError": true }),
                    }),
                    _ => None,
                };
                match result {
                    Some(r) => json!({ "jsonrpc": "2.0", "id": id, "result": r }),
                    None => json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32601, "message": "method not found" } }),
                }
            }),
        };
        if let Some(r) = reply {
            send(r)?;
        }
    }
    Ok(())
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let outcome = match args.first().map(String::as_str) {
        None | Some("help" | "--help" | "-h") => {
            println!("{USAGE}");
            Ok(())
        }
        Some("guide") => {
            println!("{GUIDE}");
            Ok(())
        }
        Some("mcp") => mcp(),
        Some(_) => cli(&args).map(|v| println!("{}", serde_json::to_string_pretty(&v).unwrap_or_default())),
    };
    if let Err(e) = outcome {
        eprintln!("error: {e}");
        std::process::exit(1);
    }
}
