//! Reading and writing spreadsheet files: which paths the app takes, versions, atomic saves and renames.

use base64::Engine;
use base64::prelude::BASE64_URL_SAFE_NO_PAD;
use sha2::{Digest, Sha256};
use std::borrow::Cow;
use std::collections::HashSet;
use std::fs::{self, File, Metadata, OpenOptions};
use std::io::{self, ErrorKind, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Condvar, Mutex, PoisonError};
use std::time::UNIX_EPOCH;

/// What Cellestra saves.
const SAVED: [&str; 3] = ["ods", "csv", "tsv"];
/// Excel workbooks, which it converts to a new .ods and never writes (PRD §8.19).
const CONVERTED: [&str; 2] = ["xlsx", "xlsm"];
/// The longest file name most file systems take, in UTF-8 bytes.
const MAX_NAME_BYTES: usize = 255;
/// LibreOffice's lock files are a few hundred bytes; more than this is not one.
const LOCK_FILE_MAX_BYTES: u64 = 4096;
const HASH_PREFIX: &str = "sha256:";
/// Modification times within this many ms count as equal (some file systems round them).
pub const MTIME_SLACK_MS: f64 = 1.0;

/// A failed file call as the page gets it. It knows a missing file by `ENOENT`.
pub fn describe(error: &io::Error, path: &Path) -> String {
    match error.kind() {
        ErrorKind::NotFound => format!("ENOENT: no such file or directory, “{}”", path.display()),
        _ => error.to_string(),
    }
}

pub fn file_name(path: &Path) -> String {
    path.file_name().unwrap_or_default().to_string_lossy().into_owned()
}

fn extension(path: &Path) -> Option<String> {
    // A name that is only an extension (".csv") counts, as it always has.
    let name = path.file_name()?.to_str()?;
    Some(name.rsplit_once('.')?.1.to_ascii_lowercase())
}

/// The lower-case extension of a path Cellestra saves, or None.
pub fn saved_format(path: &Path) -> Option<&'static str> {
    let ext = extension(path)?;
    SAVED.into_iter().find(|known| *known == ext)
}

/// A path Cellestra may open: a spreadsheet it saves, or an Excel workbook.
pub fn is_spreadsheet(path: &Path) -> bool {
    let known = |ext: String| SAVED.contains(&ext.as_str()) || CONVERTED.contains(&ext.as_str());
    !path.to_string_lossy().contains('\0') && extension(path).is_some_and(known)
}

/// Save As gets bytes the page already prepared for `suggested`'s format, so a chosen path with another extension
/// would hold the wrong bytes (zip data in a .csv). Returns why to refuse, or None.
pub fn save_as_mismatch(suggested: &Path, chosen: &Path) -> Option<String> {
    match (saved_format(suggested), saved_format(chosen)) {
        (_, None) => Some("Save as .ods, .csv, or .tsv".into()),
        (Some(want), Some(got)) if want != got => {
            Some(format!("This copy was prepared as .{want}; save it with the .{want} extension."))
        }
        _ => None,
    }
}

/// Where Export PDF writes for a name chosen in the save dialog. The dialog already asked before overwriting the name
/// it returned, but when that name lacks `.pdf` we add it, and the dialog never saw that file: true says it exists and
/// the user must be asked first.
pub fn pdf_export_target(chosen: &Path) -> (PathBuf, bool) {
    if extension(chosen).as_deref() == Some("pdf") {
        return (chosen.into(), false);
    }
    let mut name = chosen.as_os_str().to_owned();
    name.push(".pdf");
    let target = PathBuf::from(name);
    let exists = target.exists();
    (target, exists)
}

/// When a file was last changed, in ms since 1970, as the page keeps it.
pub fn modified_ms(meta: &Metadata) -> f64 {
    let time = meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok());
    time.map_or(0.0, |t| t.as_secs_f64() * 1000.0)
}

/// The version of a file's contents: a hash, so an edit that keeps the size and time still shows.
pub fn content_version(bytes: &[u8]) -> String {
    format!("{HASH_PREFIX}{}", BASE64_URL_SAFE_NO_PAD.encode(Sha256::digest(bytes)))
}

/// Did the file change since it was read at `expected` (a `content_version`)? A touch that keeps the contents is not a
/// change. A bare number is a modification time from an older version's recovery data, and is compared as one.
pub fn changed_since(expected: &str, bytes: &[u8], modified: f64) -> bool {
    if expected.starts_with(HASH_PREFIX) {
        return content_version(bytes) != expected;
    }
    expected.parse::<f64>().map_or(true, |time| (modified - time).abs() > MTIME_SLACK_MS || time.is_nan())
}

/// `path` made absolute against `folder`, with `.` and `..` taken out.
pub fn resolve(folder: &Path, path: &Path) -> PathBuf {
    let mut found = PathBuf::new();
    for part in folder.join(path).components() {
        match part {
            Component::CurDir => {}
            Component::ParentDir => {
                found.pop();
            }
            part => found.push(part),
        }
    }
    found
}

/// The spreadsheets on a command line, made absolute against the folder it ran in.
pub fn spreadsheet_args(args: &[String], folder: &Path) -> Vec<PathBuf> {
    let files = args.iter().filter(|a| !a.starts_with('-')).map(Path::new);
    files.filter(|p| saved_format(p).is_some()).map(|p| resolve(folder, p)).collect()
}

/// The text of LibreOffice's lock file beside `path` (`.~lock.<name>#`), or None when there is none. Only read, never
/// written or removed: the page warns that the file is open in LibreOffice.
pub fn read_lock_file(path: &Path) -> Option<String> {
    let lock = path.with_file_name(format!(".~lock.{}#", file_name(path)));
    let mut bytes = Vec::new();
    File::open(lock).ok()?.take(LOCK_FILE_MAX_BYTES).read_to_end(&mut bytes).ok()?;
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

#[cfg(unix)]
fn writable(path: &Path) -> bool {
    use std::os::unix::ffi::OsStrExt;
    let Ok(name) = std::ffi::CString::new(path.as_os_str().as_bytes()) else { return false };
    // SAFETY: `name` is a C string that outlives the call.
    unsafe { libc::access(name.as_ptr(), libc::W_OK) == 0 }
}

#[cfg(not(unix))]
fn writable(path: &Path) -> bool {
    fs::metadata(path).is_ok_and(|m| !m.permissions().readonly())
}

#[cfg(unix)]
fn has_other_names(meta: &Metadata) -> bool {
    use std::os::unix::fs::MetadataExt;
    meta.nlink() > 1
}

/// Windows tells the number of hard links only through a call of its own; a save there gives the file one name.
#[cfg(not(unix))]
fn has_other_names(_meta: &Metadata) -> bool {
    false
}

/// Gives a new file the mode, and where permitted the owner, of the one it replaces.
#[cfg(unix)]
fn take_over(new: &File, old: Option<&Metadata>) -> io::Result<()> {
    use std::os::unix::fs::{MetadataExt, PermissionsExt, fchown};
    let mode = old.map_or(0o644, |m| m.mode() & 0o7777);
    new.set_permissions(fs::Permissions::from_mode(mode))?;
    if let Some(old) = old {
        // Only the superuser may give a file away.
        let _ = fchown(new, Some(old.uid()), Some(old.gid()));
    }
    Ok(())
}

#[cfg(not(unix))]
fn take_over(_new: &File, _old: Option<&Metadata>) -> io::Result<()> {
    Ok(())
}

/// The file a path names after following symlinks; a path that doesn't exist yet is its own target.
fn real_target(path: &Path) -> PathBuf {
    if let Ok(real) = fs::canonicalize(path) {
        return real;
    }
    // A link to nothing: write where it points.
    let folder = path.parent().unwrap_or(Path::new("/"));
    fs::read_link(path).map_or_else(|_| path.into(), |to| resolve(folder, &to))
}

/// Puts a rename in `folder` on the disk, not just the file's bytes.
fn sync_folder(folder: &Path) -> io::Result<()> {
    if cfg!(windows) {
        return Ok(());
    }
    match File::open(folder).and_then(|f| f.sync_all()) {
        // Some network volumes can't.
        Err(e)
            if matches!(
                e.kind(),
                ErrorKind::PermissionDenied | ErrorKind::InvalidInput | ErrorKind::Unsupported
            ) =>
        {
            Ok(())
        }
        done => done,
    }
}

/// Atomic save: a temp file beside the target, flushed, renamed over it, and the folder flushed. A symlink is followed,
/// so the link stays and its target is replaced. A file with more names (hard links) is written in place, since a
/// rename would split them. A read-only file is refused, though the folder would allow the rename.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let real = real_target(path);
    let old = fs::metadata(&real).ok();
    if old.is_some() && !writable(&real) {
        return Err(format!("“{}” is read-only", file_name(path)));
    }
    let written = match &old {
        Some(meta) if has_other_names(meta) => write_in_place(&real, bytes),
        _ => replace(&real, bytes, old.as_ref()),
    };
    written.map_err(|e| describe(&e, path))
}

/// Not atomic: the new bytes go over the old ones first and the file is cut to length only after, so a crash part-way
/// leaves the new bytes at the front, never an empty file.
fn write_in_place(file: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut f = OpenOptions::new().write(true).open(file)?;
    f.write_all(bytes)?;
    f.set_len(bytes.len() as u64)?;
    f.sync_all()
}

fn replace(file: &Path, bytes: &[u8], old: Option<&Metadata>) -> io::Result<()> {
    static COUNT: AtomicU64 = AtomicU64::new(0);
    let n = COUNT.fetch_add(1, Ordering::Relaxed);
    let now = UNIX_EPOCH.elapsed().unwrap_or_default().as_nanos();
    // A name of its own, so two saves of one file can't delete each other's.
    let temp = file.with_file_name(format!(".{}.{:x}-{now:x}-{n}.tmp", file_name(file), std::process::id()));
    let mut f = OpenOptions::new().write(true).create_new(true).open(&temp)?;
    let written = (|| {
        take_over(&f, old)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        drop(f);
        fs::rename(&temp, file)
    })();
    if let Err(e) = written {
        let _ = fs::remove_file(&temp);
        return Err(e);
    }
    sync_folder(file.parent().unwrap_or(Path::new("/")))
}

fn composed(text: &str) -> Cow<'_, str> {
    icu_normalizer::ComposingNormalizerBorrowed::new_nfc().normalize(text)
}

/// The path a rename of `path` to `name` gives, in the same folder. Refuses a name with a folder in it, a hidden or
/// control-character name, and another extension: a rename never changes the format.
pub fn renamed_path(path: &Path, name: &str) -> Result<PathBuf, String> {
    let name = composed(name);
    let bad = |c: char| c.is_ascii_control() || c == '/' || c == '\\';
    if name.is_empty() || name.contains(bad) || name.starts_with('.') || name.ends_with('.') {
        return Err("Bad file name".into());
    }
    if name.len() > MAX_NAME_BYTES {
        return Err("The file name is too long".into());
    }
    let to = path.with_file_name(&*name);
    if extension(&to) != extension(path) {
        return Err("A rename keeps the file type".into());
    }
    Ok(to)
}

#[cfg(unix)]
fn same_file(a: &Metadata, b: &Metadata) -> bool {
    use std::os::unix::fs::MetadataExt;
    (a.dev(), a.ino()) == (b.dev(), b.ino())
}

/// Windows volumes fold case, so a name that differs only in case is the same file. The caller checked the names.
#[cfg(not(unix))]
fn same_file(a: &Metadata, b: &Metadata) -> bool {
    a.modified().ok() == b.modified().ok() && a.len() == b.len() && a.created().ok() == b.created().ok()
}

#[derive(Debug, PartialEq)]
pub enum Renamed {
    Done,
    /// Another file has that name, and keeps it.
    Exists,
}

/// Renames `from` to `to` without replacing a file already called `to`: the new name is a hard link (which fails if it
/// is taken), then the old one goes. Where the volume has no hard links, it checks and renames. A change of case on a
/// volume that ignores case finds the same file at `to` and renames it in place.
pub fn rename_no_replace(from: &Path, to: &Path) -> io::Result<Renamed> {
    let source = fs::metadata(from)?;
    match fs::metadata(to) {
        Ok(existing) if !same_file(&existing, &source) => return Ok(Renamed::Exists),
        Ok(_) => fs::rename(from, to)?,
        Err(_) => match fs::hard_link(from, to) {
            Ok(()) => {
                if let Err(e) = fs::remove_file(from) {
                    // The old name couldn't go: drop the new one again, so the file keeps the one name it had.
                    fs::remove_file(to)?;
                    return Err(e);
                }
            }
            Err(e) if e.kind() == ErrorKind::AlreadyExists => return Ok(Renamed::Exists),
            Err(e) if e.kind() == ErrorKind::NotFound => return Err(e),
            // No hard links here (FAT, exFAT, some network volumes).
            Err(_) if to.exists() => return Ok(Renamed::Exists),
            Err(_) => fs::rename(from, to)?,
        },
    }
    sync_folder(to.parent().unwrap_or(Path::new("/")))?;
    Ok(Renamed::Done)
}

/// One change at a time for each file, so a save's check and its write can't interleave with another save's.
#[derive(Default)]
pub struct FileLocks {
    busy: Mutex<HashSet<String>>,
    freed: Condvar,
}

impl FileLocks {
    /// Runs `change` once no other change of these files is going on.
    pub fn hold<T>(&self, paths: &[&Path], change: impl FnOnce() -> T) -> T {
        let keys: HashSet<String> = paths.iter().map(|p| lock_key(p)).collect();
        let held = Held { locks: self, keys };
        let busy = self.busy.lock().unwrap_or_else(PoisonError::into_inner);
        let mut busy = self
            .freed
            .wait_while(busy, |busy| !busy.is_disjoint(&held.keys))
            .unwrap_or_else(PoisonError::into_inner);
        busy.extend(held.keys.iter().cloned());
        drop(busy);
        let done = change();
        drop(held);
        done
    }
}

/// Frees its files when it goes, also after a panic.
struct Held<'a> {
    locks: &'a FileLocks,
    keys: HashSet<String>,
}

impl Drop for Held<'_> {
    fn drop(&mut self) {
        let mut busy = self.locks.busy.lock().unwrap_or_else(PoisonError::into_inner);
        busy.retain(|key| !self.keys.contains(key));
        self.locks.freed.notify_all();
    }
}

/// Paths are compared with case folded where volumes usually ignore it (macOS, Windows).
fn lock_key(path: &Path) -> String {
    let path = path.to_string_lossy();
    if cfg!(target_os = "linux") { path.into_owned() } else { composed(&path).to_lowercase() }
}

#[cfg(test)]
mod tests;
