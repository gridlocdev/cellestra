//! The page's file calls. The page names a path; only files the user picked or opened are touched.

use serde::Deserialize;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::{fs, io};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{Manager, State, WebviewWindow};

use crate::dialogs::{self, Question};
use crate::files::{
    Renamed, changed_since, content_version, describe, file_name, is_spreadsheet, modified_ms,
    read_lock_file, rename_no_replace, renamed_path, save_as_mismatch, saved_format, write_atomic,
};
use crate::{Desktop, lock, tell_page, watch};

/// The page tells these apart by the word in front (packages/ui/src/platform/native.ts).
const CONFLICT: &str = "CELLESTRA_CONFLICT: the file changed on disk";
const EXISTS: &str = "CELLESTRA_EXISTS: another file has that name";
const LOCKED: &str = "CELLESTRA_LOCKED: the file is open in LibreOffice";
const FORBIDDEN: &str = "Forbidden";

impl Desktop {
    /// The page has this file now: it may come back to it, and a change of ours isn't one from outside.
    fn opened(&self, window: &WebviewWindow, path: &Path, modified: f64) {
        self.grants.grant(path);
        lock(&self.known_times).insert(path.into(), modified);
        if self.headless {
            lock(&self.log).recent.push(path.into());
            return;
        }
        #[cfg(target_os = "macos")]
        crate::mac::note_recent(window.app_handle(), path);
        #[cfg(not(target_os = "macos"))]
        let _ = window;
    }
}

/// A file with its bytes as they are: the length of the JSON about it, that JSON, then the bytes.
fn framed(about: &Value, bytes: &[u8]) -> Response {
    let about = about.to_string();
    let length = u32::try_from(about.len()).unwrap_or(u32::MAX);
    Response::new([&length.to_le_bytes(), about.as_bytes(), bytes].concat())
}

/// The same from the page.
fn unframed<T: for<'de> Deserialize<'de>>(request: &Request) -> Result<(T, Vec<u8>), String> {
    let InvokeBody::Raw(body) = request.body() else { return Err("The file has no bytes".into()) };
    let parts = body
        .split_first_chunk()
        .and_then(|(length, rest)| rest.split_at_checked(usize::try_from(u32::from_le_bytes(*length)).ok()?));
    let (about, bytes) = parts.ok_or("The file was cut short")?;
    Ok((serde_json::from_slice(about).map_err(|e| e.to_string())?, bytes.to_vec()))
}

fn read(window: &WebviewWindow, path: &Path) -> Result<Response, String> {
    let failed = |e: io::Error| describe(&e, path);
    let modified = modified_ms(&fs::metadata(path).map_err(failed)?);
    let bytes = fs::read(path).map_err(failed)?;
    window.state::<Desktop>().opened(window, path, modified);
    let about = json!({
        "path": path, "name": file_name(path), "modified": modified,
        "version": content_version(&bytes), "lock": read_lock_file(path),
    });
    Ok(framed(&about, &bytes))
}

fn saved(window: &WebviewWindow, path: &Path, version: &str) -> Result<Value, String> {
    let modified = modified_ms(&fs::metadata(path).map_err(|e| describe(&e, path))?);
    window.state::<Desktop>().opened(window, path, modified);
    Ok(json!({ "path": path, "name": file_name(path), "modified": modified, "version": version }))
}

/// Saves unless the contents changed since the page read them at `expected`.
fn write(window: &WebviewWindow, path: &Path, bytes: &[u8], expected: Option<&str>) -> Result<Value, String> {
    // An Excel workbook is only ever read: its converted copy is saved as a new file.
    if saved_format(path).is_none() {
        return Err(FORBIDDEN.into());
    }
    window.state::<Desktop>().locks.hold(&[path], || {
        if let Some(expected) = expected
            && let (Ok(now), Ok(meta)) = (fs::read(path), fs::metadata(path))
            && changed_since(expected, &now, modified_ms(&meta))
        {
            return Err(CONFLICT.into());
        }
        write_atomic(path, bytes)?;
        saved(window, path, &content_version(bytes))
    })
}

/// The page's Open. Null when it was cancelled.
#[tauri::command(async)]
pub fn open_dialog(window: WebviewWindow) -> Result<Response, String> {
    dialogs::pick_to_open(&window).map_or_else(|| Ok(framed(&Value::Null, &[])), |path| read(&window, &path))
}

/// The page may ask for a path the app never gave it (an old recent file): it is opened only if it exists and the user
/// agrees.
#[tauri::command(async)]
pub fn read_file(window: WebviewWindow, desktop: State<Desktop>, path: PathBuf) -> Result<Response, String> {
    if !desktop.grants.has(&path) {
        if !path.is_absolute() || !is_spreadsheet(&path) {
            return Err(FORBIDDEN.into());
        }
        fs::metadata(&path).map_err(|e| describe(&e, &path))?;
        let question = Question {
            message: &format!("Open “{}”?", file_name(&path)),
            detail: &path.to_string_lossy(),
            first: "Open",
            second: "Cancel",
            warning: false,
        };
        if !dialogs::ask(&window, &question, false) {
            return Err("Opening the file was cancelled".into());
        }
    }
    read(&window, &path)
}

#[derive(Deserialize)]
struct Save {
    path: PathBuf,
    expected: Option<String>,
    force: bool,
}

#[tauri::command(async)]
pub fn save_file(
    window: WebviewWindow,
    desktop: State<'_, Desktop>,
    request: Request<'_>,
) -> Result<Value, String> {
    let (save, bytes) = unframed::<Save>(&request)?;
    if !desktop.grants.has(&save.path) {
        return Err(FORBIDDEN.into());
    }
    write(&window, &save.path, &bytes, save.expected.as_deref().filter(|_| !save.force))
}

#[derive(Deserialize)]
struct SaveAs {
    name: String,
}

/// The page's Save As. Null when it was cancelled.
#[tauri::command(async)]
pub fn save_dialog(window: WebviewWindow, request: Request<'_>) -> Result<Value, String> {
    let (SaveAs { name }, bytes) = unframed(&request)?;
    let Some(path) = dialogs::pick_to_save(&window, &name) else { return Ok(Value::Null) };
    match save_as_mismatch(Path::new(&name), &path) {
        Some(refused) => Err(refused),
        None => write(&window, &path, &bytes, None),
    }
}

/// Gives a file a new name in its folder (PRD §6.1). Never replaces another file, and leaves one that LibreOffice has
/// open alone.
#[tauri::command(async)]
pub fn rename_file(
    window: WebviewWindow,
    desktop: State<Desktop>,
    path: PathBuf,
    name: &str,
) -> Result<Value, String> {
    if !desktop.grants.has(&path) || saved_format(&path).is_none() {
        return Err(FORBIDDEN.into());
    }
    let to = renamed_path(&path, name)?;
    desktop.locks.hold(&[&path, &to], || {
        if read_lock_file(&path).is_some() {
            return Err(LOCKED.into());
        }
        match rename_no_replace(&path, &to).map_err(|e| describe(&e, &path))? {
            Renamed::Exists => Err(EXISTS.into()),
            Renamed::Done => {
                let bytes = fs::read(&to).map_err(|e| describe(&e, &to))?;
                saved(&window, &to, &content_version(&bytes))
            }
        }
    })
}

/// Tells the page when another app changes the open file. Null stops.
#[tauri::command(async)]
pub fn watch_file(window: WebviewWindow, desktop: State<Desktop>, path: Option<PathBuf>) {
    let mut watch = lock(&desktop.watch);
    *watch = None;
    let Some(path) = path.filter(|p| desktop.grants.has(p)) else { return };
    let file = path.clone();
    let changed = move || {
        // Gone for now (being replaced, or deleted): a later event will tell.
        let Ok(meta) = fs::metadata(&file) else { return };
        let desktop = window.state::<Desktop>();
        let known = lock(&desktop.known_times).get(&file).copied();
        let ours =
            known.is_some_and(|time| (modified_ms(&meta) - time).abs() <= crate::files::MTIME_SLACK_MS);
        if !ours && let Err(e) = tell_page(&window, "externalChange", &json!(file)) {
            eprintln!("The page could not be told that the file changed: {e}");
        }
    };
    match watch::watch_file(&path, watch::SETTLE, changed) {
        Ok(started) => *watch = Some(started),
        Err(e) => eprintln!("Could not watch {}: {e}", path.display()),
    }
}

/// The path of the file just dropped on the page, which only knows its name; saving then goes back to it.
#[cfg(target_os = "macos")]
#[tauri::command]
pub fn dropped_path(desktop: State<Desktop>, name: &str) -> Option<PathBuf> {
    let files = crate::mac::dropped_files();
    let file = files.into_iter().find(|f| file_name(f) == name && is_spreadsheet(f))?;
    desktop.grants.grant(&file);
    Some(file)
}

#[cfg(target_os = "macos")]
#[tauri::command(async)]
pub fn print(
    window: WebviewWindow,
    desktop: State<Desktop>,
    html: String,
    paper: crate::print::Paper,
) -> Result<bool, String> {
    if desktop.headless {
        lock(&desktop.log).dialogs.push("Print".into());
        return Ok(true);
    }
    crate::print::print(&window, window.app_handle(), html, paper.sound())
}

/// Saves a document as PDF where the user picks: the path, or null when it was cancelled.
#[cfg(target_os = "macos")]
#[tauri::command(async)]
pub fn export_pdf(
    window: WebviewWindow,
    html: String,
    name: &str,
    paper: crate::print::Paper,
) -> Result<Option<PathBuf>, String> {
    let Some(chosen) = dialogs::pick_to_save(&window, name) else { return Ok(None) };
    let (target, ask) = crate::files::pdf_export_target(&chosen);
    if ask {
        let question = Question {
            message: &format!("“{}” already exists. Do you want to replace it?", file_name(&target)),
            detail: &target.to_string_lossy(),
            first: "Cancel",
            second: "Replace",
            warning: true,
        };
        if dialogs::ask(&window, &question, true) {
            return Ok(None);
        }
    }
    let temp = std::env::temp_dir().join(format!("cellestra-{}-{}.pdf", std::process::id(), export_number()));
    let made = crate::print::save_pdf(window.app_handle(), html, paper.sound(), &temp)
        .and_then(|()| fs::read(&temp).map_err(|e| describe(&e, &temp)));
    let _ = fs::remove_file(&temp);
    write_atomic(&target, &made?)?;
    Ok(Some(target))
}

#[cfg(target_os = "macos")]
fn export_number() -> u32 {
    use std::sync::atomic::{AtomicU32, Ordering};
    static COUNT: AtomicU32 = AtomicU32::new(0);
    COUNT.fetch_add(1, Ordering::Relaxed)
}
