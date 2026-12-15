//! The files the page may read, save and watch: ones the user picked in a dialog, opened from the system, or opened
//! before. They are kept in `granted-files.json`, so recent files and recovery still work after a restart.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use crate::files::{is_spreadsheet, resolve, write_atomic};

const LIMIT: usize = 200;

pub struct PathGrants {
    file: PathBuf,
    /// Newest first.
    paths: Mutex<Vec<PathBuf>>,
}

impl PathGrants {
    /// A missing or unreadable file starts empty.
    pub fn load(file: PathBuf) -> Self {
        let saved = fs::read(&file).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok());
        let saved = saved.unwrap_or(serde_json::Value::Null);
        let names = saved.as_array().into_iter().flatten().filter_map(|v| v.as_str().map(PathBuf::from));
        let paths = names.filter(|p| is_spreadsheet(p)).take(LIMIT).collect();
        Self { file, paths: Mutex::new(paths) }
    }

    pub fn has(&self, path: &Path) -> bool {
        let known = |p| self.paths.lock().unwrap_or_else(PoisonError::into_inner).contains(&p);
        path.is_absolute() && is_spreadsheet(path) && known(resolve(Path::new("/"), path))
    }

    pub fn grant(&self, path: &Path) {
        if !path.is_absolute() || !is_spreadsheet(path) {
            return;
        }
        let path = resolve(Path::new("/"), path);
        let mut paths = self.paths.lock().unwrap_or_else(PoisonError::into_inner);
        paths.retain(|p| *p != path);
        paths.insert(0, path);
        paths.truncate(LIMIT);
        let names: Vec<_> = paths.iter().map(|p| p.to_string_lossy()).collect();
        let text = serde_json::json!(names).to_string();
        // Still held for this run. The lock is kept, so two grants can't write out of order.
        if let Err(e) = write_atomic(&self.file, text.as_bytes()) {
            eprintln!("Could not remember the opened files: {e}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::temp_dir;

    #[test]
    fn knows_only_granted_spreadsheets_and_remembers_them() {
        let temp = temp_dir();
        let file = temp.path().join("granted-files.json");
        let grants = PathGrants::load(file.clone());
        grants.grant(Path::new("/a/b.ods"));
        grants.grant(Path::new("/a/../a/c.csv"));
        grants.grant(Path::new("/etc/passwd"));
        grants.grant(Path::new("relative.ods"));
        assert!(grants.has(Path::new("/a/b.ods")) && grants.has(Path::new("/a/c.csv")));
        assert!(grants.has(Path::new("/a/x/../b.ods")));
        assert!(!grants.has(Path::new("/etc/passwd")) && !grants.has(Path::new("relative.ods")));
        assert_eq!(fs::read_to_string(&file).unwrap(), r#"["/a/c.csv","/a/b.ods"]"#);
        let again = PathGrants::load(file);
        assert!(again.has(Path::new("/a/b.ods")) && !again.has(Path::new("/a/d.ods")));
    }

    #[test]
    fn keeps_the_newest_up_to_the_limit() {
        let temp = temp_dir();
        let grants = PathGrants::load(temp.path().join("granted-files.json"));
        for n in 0..=LIMIT {
            grants.grant(Path::new(&format!("/{n}.ods")));
        }
        assert!(!grants.has(Path::new("/0.ods")));
        grants.grant(Path::new("/1.ods"));
        grants.grant(Path::new("/new.ods"));
        assert!(grants.has(Path::new("/1.ods")) && !grants.has(Path::new("/2.ods")));
    }

    #[test]
    fn a_damaged_file_starts_empty_and_odd_entries_are_left_out() {
        let temp = temp_dir();
        let file = temp.path().join("granted-files.json");
        fs::write(&file, "nonsense").unwrap();
        assert!(!PathGrants::load(file.clone()).has(Path::new("/a.ods")));
        fs::write(&file, r#"["/a.ods", 4, "/b.txt", null]"#).unwrap();
        let grants = PathGrants::load(file);
        assert!(grants.has(Path::new("/a.ods")) && !grants.has(Path::new("/b.txt")));
    }
}
