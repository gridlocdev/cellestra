use super::*;
use crate::testing::temp_dir;
use std::time::Duration;

fn read(path: &Path) -> String {
    fs::read_to_string(path).unwrap()
}

#[cfg(unix)]
fn mode(path: &Path) -> u32 {
    use std::os::unix::fs::PermissionsExt;
    fs::metadata(path).unwrap().permissions().mode() & 0o777
}

#[cfg(unix)]
fn set_mode(path: &Path, mode: u32) {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(path, fs::Permissions::from_mode(mode)).unwrap();
}

#[cfg(unix)]
#[test]
fn a_save_keeps_the_files_mode() {
    let temp = temp_dir();
    let file = temp.path().join("mode.ods");
    fs::write(&file, "a").unwrap();
    set_mode(&file, 0o600);
    write_atomic(&file, b"b").unwrap();
    assert_eq!((mode(&file), read(&file).as_str()), (0o600, "b"));
    let new = temp.path().join("new.csv");
    write_atomic(&new, b"x").unwrap();
    assert_eq!((mode(&new), read(&new).as_str()), (0o644, "x"));
}

#[cfg(unix)]
#[test]
fn a_save_writes_through_a_hard_link_instead_of_splitting_it() {
    let temp = temp_dir();
    let (file, other) = (temp.path().join("linked.ods"), temp.path().join("other.ods"));
    fs::write(&file, "one-longer").unwrap();
    fs::hard_link(&file, &other).unwrap();
    write_atomic(&file, b"two").unwrap();
    assert_eq!(read(&other), "two");
    write_atomic(&file, b"a longer third version").unwrap();
    assert_eq!(read(&other), "a longer third version");
}

#[cfg(unix)]
#[test]
fn a_save_refuses_a_read_only_file() {
    // SAFETY: the call only asks who runs the tests; root may write anything.
    if unsafe { libc::getuid() } == 0 {
        return;
    }
    let temp = temp_dir();
    let file = temp.path().join("kept.ods");
    fs::write(&file, "keep").unwrap();
    set_mode(&file, 0o444);
    assert_eq!(write_atomic(&file, b"replaced"), Err("“kept.ods” is read-only".into()));
    assert_eq!(read(&file), "keep");
}

#[cfg(unix)]
#[test]
fn a_save_replaces_the_target_of_a_symlink_and_keeps_the_link() {
    use std::os::unix::fs::symlink;
    let temp = temp_dir();
    let (real, alias) = (temp.path().join("real.ods"), temp.path().join("alias.ods"));
    fs::write(&real, "a").unwrap();
    set_mode(&real, 0o600);
    symlink(&real, &alias).unwrap();
    write_atomic(&alias, b"b").unwrap();
    assert!(fs::symlink_metadata(&alias).unwrap().is_symlink());
    assert_eq!((mode(&real), read(&real).as_str()), (0o600, "b"));
    let dangling = temp.path().join("dangling.ods");
    symlink("later.ods", &dangling).unwrap();
    write_atomic(&dangling, b"c").unwrap();
    assert_eq!(read(&temp.path().join("later.ods")), "c");
}

#[test]
fn saves_at_the_same_time_all_land_and_leave_nothing_behind() {
    let temp = temp_dir();
    let file = temp.path().join("busy.ods");
    std::thread::scope(|scope| {
        for n in 0..20 {
            let file = &file;
            scope.spawn(move || write_atomic(file, format!("v{n}").as_bytes()).unwrap());
        }
    });
    assert!(read(&file).starts_with('v'));
    let names: Vec<_> = fs::read_dir(temp.path()).unwrap().map(|e| e.unwrap().file_name()).collect();
    assert_eq!(names, ["busy.ods"]);
    assert!(write_atomic(&temp.path().join("gone/a.ods"), b"x").unwrap_err().contains("ENOENT"));
}

#[test]
fn changes_of_one_file_wait_for_each_other_also_across_two_names() {
    let locks = FileLocks::default();
    let order = Mutex::new(Vec::new());
    let (a, b) = (Path::new("/x/a.ods"), Path::new("/x/b.ods"));
    let same = if cfg!(target_os = "linux") { b } else { Path::new("/X/B.ods") };
    let (entered, inside) = std::sync::mpsc::channel();
    std::thread::scope(|scope| {
        let (locks, order) = (&locks, &order);
        scope.spawn(move || {
            locks.hold(&[a, b], || {
                entered.send(()).unwrap();
                std::thread::sleep(Duration::from_millis(60));
                order.lock().unwrap().push("first");
            });
        });
        inside.recv().unwrap();
        for paths in [vec![b, a], vec![same], vec![a]] {
            scope.spawn(move || locks.hold(&paths, || order.lock().unwrap().push("later")));
        }
    });
    assert_eq!(order.into_inner().unwrap(), ["first", "later", "later", "later"]);
}

#[test]
fn arguments_are_resolved_against_the_folder_they_were_given_in() {
    let args = ["--flag", "a.ods", "../b.tsv", "notes.txt", "book.xlsx", "/abs/b.csv"].map(String::from);
    let found = spreadsheet_args(&args, Path::new("/home/me"));
    assert_eq!(found, ["/home/me/a.ods", "/home/b.tsv", "/abs/b.csv"].map(PathBuf::from));
}

#[test]
fn excel_workbooks_are_opened_but_never_written() {
    let path = Path::new;
    assert!(is_spreadsheet(path("/tmp/Book.xlsx")) && is_spreadsheet(path("/tmp/Book.XLSM")));
    assert!(!is_spreadsheet(path("/tmp/Book.txt")) && !is_spreadsheet(path("/tmp/ods")));
    assert!(!is_spreadsheet(path("/tmp/a\0.ods")));
    assert_eq!(saved_format(path("/tmp/Book.xlsx")), None);
    assert_eq!(saved_format(path("/tmp/Book.ODS")), Some("ods"));
    assert!(save_as_mismatch(path("Book.ods"), path("/tmp/Book.xlsx")).is_some());
}

#[test]
fn save_as_keeps_the_format_the_bytes_were_prepared_for() {
    let refused = |name, chosen| save_as_mismatch(Path::new(name), Path::new(chosen));
    assert_eq!(refused("Budget.ods", "/tmp/Other.ODS"), None);
    assert_eq!(refused("Budget.csv", "/tmp/x.csv"), None);
    assert!(refused("Budget.ods", "/tmp/Budget.csv").unwrap().contains(".ods extension"));
    assert!(refused("Budget.csv", "/tmp/Budget.ods").unwrap().contains(".csv extension"));
    assert!(refused("Budget.ods", "/tmp/Budget.txt").unwrap().contains("Save as"));
}

#[test]
fn a_pdf_gets_its_extension_and_asks_only_where_the_dialog_could_not() {
    let temp = temp_dir();
    let at = |name: &str| temp.path().join(name);
    fs::write(at("report.pdf"), "old").unwrap();
    fs::write(at("kept.PDF"), "old").unwrap();
    assert_eq!(pdf_export_target(&at("report")), (at("report.pdf"), true));
    assert_eq!(pdf_export_target(&at("kept.PDF")), (at("kept.PDF"), false));
    assert_eq!(pdf_export_target(&at("fresh")), (at("fresh.pdf"), false));
}

#[test]
fn a_change_is_seen_by_the_contents_not_the_time() {
    let opened = content_version(b"1,2,3");
    // As the page and the older versions write it.
    assert_eq!(content_version(b""), "sha256:47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU");
    assert!(!changed_since(&opened, b"1,2,3", 9999.0));
    assert!(changed_since(&opened, b"1,2,4", 5000.0));
    assert!(!changed_since("5000", b"x", 5000.4));
    assert!(changed_since("5000", b"x", 7000.0) && changed_since("odd", b"x", 7000.0));
}

#[test]
fn a_lock_file_is_read_and_left_where_it_is() {
    let temp = temp_dir();
    let file = temp.path().join("locked.ods");
    assert_eq!(read_lock_file(&file), None);
    let lock = temp.path().join(".~lock.locked.ods#");
    fs::write(&lock, "Ada,ada,host,14.11.2026 10:22,;").unwrap();
    assert_eq!(read_lock_file(&file).unwrap(), "Ada,ada,host,14.11.2026 10:22,;");
    fs::write(&lock, "x".repeat(5000)).unwrap();
    assert_eq!(read_lock_file(&file).unwrap().len(), 4096);
}

#[test]
fn a_new_name_keeps_the_folder_and_the_type() {
    let renamed = |name: &str| renamed_path(Path::new("/docs/a.ods"), name);
    assert_eq!(renamed("Budget 2027.ods").unwrap(), Path::new("/docs/Budget 2027.ods"));
    assert_eq!(renamed("b.ODS").unwrap(), Path::new("/docs/b.ODS"));
    assert_eq!(renamed("Cafe\u{301}.ods").unwrap(), Path::new("/docs/Café.ods"));
    for bad in ["", "b.csv", "sub/b.ods", "../b.ods", ".b.ods", "b\tc.ods", "b\\c.ods", "b.ods."] {
        assert!(renamed(bad).is_err(), "{bad}");
    }
    assert!(renamed(&format!("{}.ods", "x".repeat(260))).unwrap_err().contains("too long"));
}

#[test]
fn a_rename_never_replaces_another_file() {
    let temp = temp_dir();
    let at = |name: &str| temp.path().join(name);
    fs::write(at("mine.ods"), "MINE").unwrap();
    fs::write(at("taken.ods"), "THEIRS").unwrap();
    assert_eq!(rename_no_replace(&at("mine.ods"), &at("taken.ods")).unwrap(), Renamed::Exists);
    assert_eq!(read(&at("taken.ods")), "THEIRS");
    assert_eq!(rename_no_replace(&at("mine.ods"), &at("new.ods")).unwrap(), Renamed::Done);
    assert_eq!(read(&at("new.ods")), "MINE");
    assert!(!at("mine.ods").exists());
    // Only the case changes.
    assert_eq!(rename_no_replace(&at("new.ods"), &at("NEW.ods")).unwrap(), Renamed::Done);
    assert_eq!(read(&at("NEW.ods")), "MINE");
    assert_eq!(fs::read_dir(temp.path()).unwrap().count(), 2);
    let gone = rename_no_replace(&at("gone.ods"), &at("x.ods")).unwrap_err();
    assert!(describe(&gone, &at("gone.ods")).starts_with("ENOENT"));
}
