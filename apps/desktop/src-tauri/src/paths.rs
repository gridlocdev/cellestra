//! Where the desktop app keeps its own files.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

/// The start of the name of each headless run's profile folder in the system's temporary folder.
pub const HEADLESS_PREFIX: &str = "cellestra-headless-";
/// A profile younger than this may belong to a run that is still going.
const STALE: Duration = Duration::from_secs(60 * 60);

/// The environment variables the app reads, gathered once so tests can pass their own.
pub type Env = HashMap<String, String>;

/// `--headless` or CELLESTRA_HEADLESS=1, for automated checks: nothing is ever shown on the screen.
pub fn is_headless(args: &[String], env: &Env) -> bool {
    args.iter().any(|a| a == "--headless") || env.get("CELLESTRA_HEADLESS").is_some_and(|v| v == "1")
}

#[derive(Debug, PartialEq)]
pub struct Profile {
    pub folder: PathBuf,
    /// True for a check's own folder, with its own page storage: the user's is never used.
    pub overridden: bool,
}

/// The path in an environment variable, if it holds one.
pub fn named(env: &Env, name: &str) -> Option<PathBuf> {
    let path = env.get(name).filter(|path| !path.is_empty())?;
    Some(std::path::absolute(path).unwrap_or_else(|_| PathBuf::from(path)))
}

/// CELLESTRA_USER_DATA moves the profile to another folder, and a headless run without that gets a fresh one from
/// `make_temp`. `config` is the system's folder for app settings: `Cellestra` inside it is where the Electron versions
/// kept theirs.
pub fn profile(env: &Env, headless: bool, config: &Path, make_temp: impl FnOnce() -> PathBuf) -> Profile {
    let own = named(env, "CELLESTRA_USER_DATA").or_else(|| headless.then(make_temp));
    Profile { overridden: own.is_some(), folder: own.unwrap_or_else(|| config.join("Cellestra")) }
}

/// Removes earlier headless runs' profiles from `temp`: folders named for them that are over an hour old.
pub fn remove_stale_profiles(temp: &Path, now: SystemTime) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(temp) else { return Vec::new() };
    entries
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().starts_with(HEADLESS_PREFIX))
        .filter(|e| {
            e.metadata().is_ok_and(|m| {
                m.is_dir() && m.modified().is_ok_and(|t| now.duration_since(t).is_ok_and(|age| age > STALE))
            })
        })
        .map(|e| e.path())
        .filter(|folder| std::fs::remove_dir_all(folder).is_ok())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn env(pairs: &[(&str, &str)]) -> Env {
        pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect()
    }

    #[test]
    fn headless_comes_from_the_flag_or_the_variable() {
        assert!(is_headless(&["cellestra".into(), "--headless".into()], &env(&[])));
        assert!(is_headless(&[], &env(&[("CELLESTRA_HEADLESS", "1")])));
        assert!(!is_headless(&["cellestra".into()], &env(&[("CELLESTRA_HEADLESS", "0")])));
    }

    #[test]
    fn a_check_never_uses_the_users_profile() {
        let of = |vars, headless| profile(&env(vars), headless, Path::new("/config"), || "/temp/run".into());
        assert_eq!(of(&[], false), Profile { folder: "/config/Cellestra".into(), overridden: false });
        assert_eq!(of(&[], true), Profile { folder: "/temp/run".into(), overridden: true });
        let given = [("CELLESTRA_USER_DATA", "/profile")];
        assert_eq!(of(&given, false), Profile { folder: "/profile".into(), overridden: true });
    }

    #[test]
    fn only_old_headless_profiles_are_removed() {
        let temp = crate::testing::temp_dir();
        let old = temp.path().join("cellestra-headless-1");
        std::fs::create_dir(&old).unwrap();
        std::fs::create_dir(temp.path().join("other")).unwrap();
        assert!(remove_stale_profiles(temp.path(), SystemTime::now()).is_empty());
        let later = SystemTime::now() + STALE * 2;
        assert_eq!(remove_stale_profiles(temp.path(), later), [old]);
        assert!(temp.path().join("other").exists());
    }
}
