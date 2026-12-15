//! Versions up to 1.1 ran on Electron, which kept the page's settings, its recent files and the snapshots of unsaved
//! work in Chromium's storage. The first start of a later version copies them over, once. Remove this, and
//! chromium_idb.rs, when nobody updates from 1.1.

use rusty_leveldb::{DB, LdbIterator, Options};
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use crate::chromium_idb::read_records;
use crate::files::write_atomic;

/// How Chromium's `Local Storage` database names the old app's entries: origin, a zero byte, then the key.
const PREFIX: &[u8] = b"_app://cellestra\0";
const DATABASE: &str = "IndexedDB/app_cellestra_0.indexeddb.leveldb";
const BLOBS: &str = "IndexedDB/app_cellestra_0.indexeddb.blob";
const DONE_FILE: &str = "electron-import.json";

/// What the page puts into its own storage (bridge.js).
#[derive(Default, Serialize)]
pub struct Imported {
    /// The page's settings, by their `localStorage` keys.
    pub settings: BTreeMap<String, String>,
    /// The recent files.
    pub recent: Vec<Value>,
    /// Snapshots of unsaved work that a crash left.
    pub recovery: Vec<Value>,
}

/// Chromium marks each string: 0 for UTF-16, 1 for Latin-1.
fn decode(bytes: &[u8]) -> Option<String> {
    match bytes.split_first()? {
        (0, rest) if rest.len() % 2 == 0 => {
            let units: Vec<u16> = rest.as_chunks().0.iter().map(|c| u16::from_le_bytes(*c)).collect();
            String::from_utf16(&units).ok()
        }
        (1, rest) => Some(rest.iter().map(|&b| char::from(b)).collect()),
        _ => None,
    }
}

fn read_settings(database: &Path) -> Result<BTreeMap<String, String>, String> {
    let options = Options { create_if_missing: false, ..Options::default() };
    let mut db = DB::open(database, options).map_err(|e| e.to_string())?;
    let mut entries = db.new_iter().map_err(|e| e.to_string())?;
    let mut found = BTreeMap::new();
    while let Some((key, value)) = entries.next() {
        if let Some(name) = key.strip_prefix(PREFIX).and_then(decode)
            && let Some(text) = decode(&value)
        {
            found.insert(name, text);
        }
    }
    Ok(found)
}

/// Runs `read` on a copy of a database, since opening one writes to it. Nothing when there is no such database.
fn on_a_copy<T: Default>(
    data: &Path,
    database: &str,
    read: impl FnOnce(&Path) -> Result<T, String>,
) -> Result<T, String> {
    let original = data.join(database);
    if !original.is_dir() {
        return Ok(T::default());
    }
    let copy = data.join("electron-import.tmp");
    let found = copy_files(&original, &copy).map_err(|e| e.to_string()).and_then(|()| read(&copy));
    let _ = fs::remove_dir_all(&copy);
    found
}

/// What the old app kept, or nothing when it was taken before or there is none. What can't be read is left out, and the
/// old app's own files stay as they were.
pub fn old_storage(data: &Path) -> Imported {
    if data.join(DONE_FILE).exists() {
        return Imported::default();
    }
    let settings = on_a_copy(data, "Local Storage/leveldb", read_settings).unwrap_or_else(|e| {
        eprintln!("Could not read the settings of the last version: {e}");
        BTreeMap::new()
    });
    let records = on_a_copy(data, DATABASE, |copy| read_records(copy, &data.join(BLOBS)));
    let records = records.unwrap_or_else(|e| {
        eprintln!("Could not read the recent files of the last version: {e}");
        Vec::new()
    });
    // The stores are told apart by what is in them.
    let keyed = records.into_iter().filter(|r| r["key"].is_string());
    let (recovery, rest): (Vec<_>, Vec<_>) = keyed.partition(|r| r["bytes"]["$bytes"].is_string());
    let recent = rest.into_iter().filter(|r| r["opened"].is_number() && r["ref"].is_object()).collect();
    Imported { settings, recent, recovery }
}

/// Remembers that the page has the old entries, so something removed later doesn't come back.
pub fn finish(data: &Path) {
    let file = data.join(DONE_FILE);
    if !file.exists()
        && let Err(e) = write_atomic(&file, b"{\"done\":true}\n")
    {
        eprintln!("Could not note that the old settings were copied: {e}");
    }
}

fn copy_files(from: &Path, to: &Path) -> std::io::Result<()> {
    let _ = fs::remove_dir_all(to);
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        // LOCK belongs to the old app, and LOG is only its diary.
        if entry.file_type()?.is_file() && entry.file_name() != "LOCK" && entry.file_name() != "LOG" {
            fs::copy(entry.path(), to.join(entry.file_name()))?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::Engine;
    use base64::prelude::BASE64_STANDARD;
    use std::path::PathBuf;

    fn copy_tree(from: &Path, to: &Path) {
        fs::create_dir_all(to).unwrap();
        for entry in fs::read_dir(from).unwrap() {
            let (from, name) = entry.map(|e| (e.path(), e.file_name())).unwrap();
            if from.is_dir() {
                copy_tree(&from, &to.join(name))
            } else {
                let _ = fs::copy(&from, to.join(name)).unwrap();
            }
        }
    }

    /// Every file under `folder`, with its contents.
    fn tree(folder: &Path) -> Vec<(PathBuf, Vec<u8>)> {
        let mut found = Vec::new();
        for entry in fs::read_dir(folder).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                found.extend(tree(&path))
            } else {
                found.push((path.clone(), fs::read(path).unwrap()))
            }
        }
        found.sort();
        found
    }

    /// A profile that the real Electron version 1.1 left (e2e/fixtures/README.md says how).
    fn old_profile() -> crate::testing::TempDir {
        let temp = crate::testing::temp_dir();
        copy_tree(
            &Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../e2e/fixtures/electron-profile"),
            temp.path(),
        );
        temp
    }

    #[test]
    fn copies_everything_the_old_app_kept_once_and_leaves_the_original() {
        let temp = old_profile();
        let before = tree(temp.path());
        let found = old_storage(temp.path());
        assert_eq!(found.settings["cellestra.theme"], "dark");
        assert_eq!(found.settings["cellestra.layout"], "bar");
        assert_eq!(found.settings["cellestra.note"], "é 🎉");

        let mut recent: Vec<_> = found.recent.iter().map(|r| r["ref"]["name"].as_str().unwrap()).collect();
        recent.sort_unstable();
        // One more was removed from the list before the old app quit.
        assert_eq!(recent, ["Budget.ods", "Café ☕ 🎉.ods", "data.csv"]);
        let budget = found.recent.iter().find(|r| r["key"] == "native:/files/Budget.ods").unwrap();
        assert_eq!(budget["ref"]["version"], "sha256:abc0");
        assert_eq!(budget["opened"], 1_790_812_800_000.5);

        let bytes = |key: &str| {
            let snapshot = found.recovery.iter().find(|r| r["key"] == key).expect(key);
            BASE64_STANDARD.decode(snapshot["bytes"]["$bytes"].as_str().unwrap()).unwrap()
        };
        assert_eq!(found.recovery.len(), 3);
        let workbook = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../e2e/fixtures/basic/budget.ods");
        assert!(bytes("session-small") == fs::read(workbook).unwrap(), "kept in the record");
        // Too large for the record: a file of its own, and one that was compressed.
        let mut x = 123_456_789_i32;
        let noise: Vec<u8> = std::iter::repeat_with(|| {
            x ^= x << 13;
            x ^= (x.cast_unsigned() >> 17).cast_signed();
            x ^= x << 5;
            x.to_le_bytes()[0]
        })
        .take(70_000)
        .collect();
        assert!(bytes("session-big") == noise, "kept in a blob");
        assert!(bytes("session-even") == [7; 90_000], "compressed");

        assert!(tree(temp.path()) == before, "the old app's files are as they were");
        finish(temp.path());
        let again = old_storage(temp.path());
        assert!(again.settings.is_empty() && again.recent.is_empty() && again.recovery.is_empty());
    }

    #[test]
    fn reads_both_kinds_of_chromium_string() {
        assert_eq!(decode(b"\x01caf\xe9").as_deref(), Some("café"));
        assert_eq!(decode(&[0, 0x3c, 0xd8, 0x89, 0xdf]).as_deref(), Some("🎉"));
        assert_eq!(decode(&[0, 1]), None);
        assert_eq!(decode(b""), None);
    }

    #[test]
    fn a_damaged_or_missing_store_is_just_empty() {
        let temp = crate::testing::temp_dir();
        assert!(old_storage(temp.path()).settings.is_empty());
        for database in ["Local Storage/leveldb", DATABASE] {
            let database = temp.path().join(database);
            fs::create_dir_all(&database).unwrap();
            fs::write(database.join("CURRENT"), "nonsense").unwrap();
        }
        let found = old_storage(temp.path());
        assert!(found.settings.is_empty() && found.recent.is_empty() && found.recovery.is_empty());
    }
}
