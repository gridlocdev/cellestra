//! Watching the open file for changes by other apps. Its folder is watched, so the watch survives the file being
//! replaced by a rename (an atomic save, ours or another app's).

use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::path::Path;
use std::sync::mpsc::{RecvTimeoutError, channel};
use std::time::Duration;

use crate::files::file_name;

/// A burst of events becomes one call after this long without another.
pub const SETTLE: Duration = Duration::from_millis(300);

/// Watches until it is dropped.
pub struct FileWatch(#[allow(dead_code)] RecommendedWatcher);

pub fn watch_file(
    file: &Path,
    settle: Duration,
    on_change: impl Fn() + Send + 'static,
) -> notify::Result<FileWatch> {
    let name = file_name(file);
    let folder = std::fs::canonicalize(file.parent().unwrap_or(Path::new("/")))?;
    let (changed, changes) = channel();
    let mut watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
        let Ok(event) = event else { return };
        // Linux also reports files being read. A change without a name may be any file's.
        let ours = event.paths.is_empty() || event.paths.iter().any(|p| file_name(p) == name);
        if ours && !matches!(event.kind, EventKind::Access(_)) {
            let _ = changed.send(());
        }
    })?;
    watcher.watch(&folder, RecursiveMode::NonRecursive)?;
    std::thread::spawn(move || {
        while changes.recv().is_ok() {
            loop {
                match changes.recv_timeout(settle) {
                    Ok(()) => {}
                    Err(RecvTimeoutError::Timeout) => break,
                    Err(RecvTimeoutError::Disconnected) => return,
                }
            }
            on_change();
        }
    });
    Ok(FileWatch(watcher))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::temp_dir;
    use std::fs;

    #[test]
    fn tells_of_the_one_file_after_a_burst_also_when_it_is_replaced() {
        let temp = temp_dir();
        let file = temp.path().join("a.ods");
        fs::write(&file, "one").unwrap();
        let (sender, told) = channel();
        let watch = watch_file(&file, Duration::from_millis(100), move || {
            let _ = sender.send(());
        })
        .unwrap();
        let quiet = || while told.recv_timeout(Duration::from_millis(600)).is_ok() {};
        // The system may still tell of the file being made.
        quiet();
        fs::write(temp.path().join("other.ods"), "x").unwrap();
        assert!(told.recv_timeout(Duration::from_millis(600)).is_err(), "another file");
        crate::files::write_atomic(&file, b"two").unwrap();
        told.recv_timeout(Duration::from_secs(10)).expect("replaced");
        quiet();
        fs::write(&file, "three").unwrap();
        told.recv_timeout(Duration::from_secs(10)).expect("written after it was replaced");
        quiet();
        drop(watch);
        fs::write(&file, "four").unwrap();
        assert!(told.recv_timeout(Duration::from_millis(600)).is_err(), "stopped");
    }
}
