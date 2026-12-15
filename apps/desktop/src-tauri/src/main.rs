//! Cellestra desktop: one window running the web build. The page reaches the system only through `cellestraNative`
//! (bridge.js), which calls the commands here and in documents.rs.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(debug_assertions)]
mod checks;
mod chromium_idb;
mod dialogs;
mod documents;
mod electron_import;
mod files;
mod grants;
#[cfg(target_os = "macos")]
mod key_capture;
#[cfg(target_os = "macos")]
mod mac;
mod menu;
mod paths;
#[cfg(target_os = "macos")]
mod print;
#[cfg(test)]
mod testing;
mod watch;
mod window;

use serde::Serialize;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU8, AtomicU32, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime};
use tauri::{AppHandle, Manager, RunEvent, State, WebviewWindow, WindowEvent};
use tauri_plugin_opener::OpenerExt;

/// How long the page has to hear a request to close before the user may force it.
const CLOSE_ACK: Duration = Duration::from_secs(3);
/// How long WebKit may take to put the page's last `localStorage` writes on disk (it gathers them for half a second).
/// A setting changed just before is lost if the app ends first.
const STORAGE_WAIT: Duration = Duration::from_millis(1000);

/// Native UI a headless run would have shown, for the checks to read instead.
#[derive(Default, Serialize)]
pub struct HeadlessLog {
    /// Links that would have opened in the browser.
    pub opened_links: Vec<String>,
    /// Dialogs that would have been shown.
    pub dialogs: Vec<String>,
    /// What the next dialogs are answered with; without one, a dialog is cancelled.
    #[serde(skip)]
    pub answers: Vec<dialogs::Answer>,
    /// Files that would have gone into the system's recent documents.
    pub recent: Vec<PathBuf>,
    /// What the mouse did on the title bar.
    pub title_bar: Vec<String>,
}

/// Files asked for, from outside the app, before a page could open them.
#[derive(Default)]
struct Waiting {
    page_ready: bool,
    files: Vec<PathBuf>,
}

pub struct Desktop {
    pub headless: bool,
    pub profile: paths::Profile,
    pub grants: grants::PathGrants,
    pub locks: files::FileLocks,
    /// When each file was last changed by us or read, so the watcher can ignore our own saves.
    pub known_times: Mutex<HashMap<PathBuf, f64>>,
    pub watch: Mutex<Option<watch::FileWatch>>,
    pub log: Mutex<HeadlessLog>,
    waiting: Mutex<Waiting>,
    /// How tall the page's title bar is, once it isn't the system's height; 0 before that.
    pub bar_height: AtomicU8,
    /// The Keyboard Shortcuts lookup holds keys back from the menu bar (key_capture.rs).
    pub capturing_keys: AtomicBool,
    /// Whether the app goes on without its window, as Mac apps do. A headless run ends with it, unless a check asks.
    pub outlives_window: AtomicBool,
    /// Each request to close has a number; `close_asked` is the one the page hasn't heard yet, or 0.
    close_asked: AtomicU32,
    /// The window is on its way out.
    closing: AtomicBool,
    quitting: AtomicBool,
    last_closed: Mutex<Option<Instant>>,
}

impl Desktop {
    fn new(profile: paths::Profile, headless: bool) -> Self {
        Self {
            headless,
            grants: grants::PathGrants::load(profile.folder.join("granted-files.json")),
            profile,
            locks: files::FileLocks::default(),
            known_times: Mutex::default(),
            watch: Mutex::default(),
            log: Mutex::default(),
            waiting: Mutex::default(),
            bar_height: AtomicU8::new(0),
            capturing_keys: AtomicBool::new(false),
            outlives_window: AtomicBool::new(cfg!(target_os = "macos") && !headless),
            close_asked: AtomicU32::new(0),
            closing: AtomicBool::new(false),
            quitting: AtomicBool::new(false),
            last_closed: Mutex::default(),
        }
    }

    /// There is no page to hear anything until it has loaded.
    pub fn page_loading(&self) {
        lock(&self.waiting).page_ready = false;
        self.capturing_keys.store(false, Ordering::SeqCst);
    }

    fn app_ends_with_window(&self) -> bool {
        !self.outlives_window.load(Ordering::SeqCst) || self.quitting.load(Ordering::SeqCst)
    }
}

/// A lock that another thread's panic doesn't poison for good.
pub fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn text<E: std::fmt::Display>(error: E) -> String {
    error.to_string()
}

#[tauri::command]
fn set_document_state(
    window: WebviewWindow,
    desktop: State<Desktop>,
    title: &str,
    dirty: bool,
    path: Option<PathBuf>,
) -> Result<(), String> {
    window.set_title(title).map_err(text)?;
    #[cfg(target_os = "macos")]
    {
        mac::show_document(&window, dirty, path.filter(|p| desktop.grants.has(p)));
        // A new title moves the traffic lights.
        window::place_lights(&window);
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (desktop, dirty, path);
    Ok(())
}

#[tauri::command]
fn set_menu(app: AppHandle, items: Vec<Value>) -> Result<(), String> {
    show_menu(&app, menu::page_items(&items)).map_err(text)
}

fn show_menu(app: &AppHandle, page: Vec<menu::Item>) -> tauri::Result<()> {
    let menus = menu::with_standard_menus(page, cfg!(target_os = "macos"));
    // A bad accelerator, say, leaves the menu bar there is.
    app.set_menu(menu::build(app, &menus)?)?;
    Ok(())
}

/// The height of the page's own title bar, so the traffic lights sit in its middle.
#[tauri::command]
fn set_title_bar_height(window: WebviewWindow, desktop: State<Desktop>, height: u8) {
    let moved = desktop.bar_height.load(Ordering::SeqCst) != 0;
    if (20..=120).contains(&height) && (moved || height != window::SYSTEM_BAR) {
        desktop.bar_height.store(height, Ordering::SeqCst);
        window::place_lights(&window);
    }
}

#[tauri::command]
fn drag_window(window: WebviewWindow, desktop: State<Desktop>) -> Result<(), String> {
    if desktop.headless {
        lock(&desktop.log).title_bar.push("drag".into());
        return Ok(());
    }
    window.start_dragging().map_err(text)
}

#[tauri::command]
fn title_bar_double_click(window: WebviewWindow, desktop: State<Desktop>) -> Result<(), String> {
    if desktop.headless {
        lock(&desktop.log).title_bar.push("double-click".into());
        return Ok(());
    }
    window::title_bar_double_click(&window).map_err(text)
}

#[cfg(target_os = "macos")]
#[tauri::command]
fn capture_keys(window: WebviewWindow, desktop: State<Desktop>, on: bool) {
    key_capture::set(&window, &desktop.capturing_keys, on, desktop.headless);
}

#[cfg(target_os = "macos")]
#[tauri::command]
fn read_clipboard() -> String {
    mac::clipboard_text()
}

/// Puts each of `parts`, a MIME type with its bytes in base64, on the clipboard.
#[cfg(target_os = "macos")]
#[tauri::command]
fn write_clipboard(parts: HashMap<String, String>) -> Result<(), String> {
    mac::write_clipboard(&parts)
}

/// The page has what the Electron version kept.
#[tauri::command(async)]
fn imported(desktop: State<Desktop>) {
    electron_import::finish(&desktop.profile.folder);
}

/// The page has heard the request to close, so it is alive: it may take its time to ask about unsaved changes.
#[tauri::command]
fn close_heard(desktop: State<Desktop>) {
    desktop.close_asked.store(0, Ordering::SeqCst);
}

#[tauri::command]
fn confirm_close(window: WebviewWindow) {
    destroy(&window);
}

/// The user stays, so a quit is over too.
#[tauri::command]
fn cancel_close(desktop: State<Desktop>) {
    desktop.quitting.store(false, Ordering::SeqCst);
}

/// A menu item was chosen: the app's own, or a command for the page.
pub fn run_menu_item(app: &AppHandle, id: &str) {
    if id == menu::QUIT {
        return quit(app);
    }
    let Some(window) = window::main(app) else { return };
    let done = match id {
        menu::MINIMIZE => window.minimize(),
        menu::MAXIMIZE => window::toggle_maximized(&window),
        id => {
            // The system flips the tick of the item chosen. Only the page knows whether it should be there.
            if let Some(item) = menu::checkbox(app, id) {
                let _ = item.is_checked().and_then(|on| item.set_checked(!on));
            }
            tell_page(&window, "command", &json!(id))
        }
    };
    if let Err(e) = done {
        eprintln!("{id} failed: {e}");
    }
}

/// Runs the page's listeners for `event` (bridge.js).
pub fn tell_page(window: &WebviewWindow, event: &str, value: &Value) -> tauri::Result<()> {
    window.eval(format!("__cellestraHost.send({}, {value})", json!(event)))
}

/// Opens a link from a cell in the browser or the mail app; anything else is refused.
fn open_link(app: &AppHandle, url: &tauri::Url) {
    if !matches!(url.scheme(), "http" | "https" | "mailto") {
        return;
    }
    let desktop = app.state::<Desktop>();
    if desktop.headless {
        lock(&desktop.log).opened_links.push(url.to_string());
    } else if let Err(e) = app.opener().open_url(url.as_str(), None::<&str>) {
        eprintln!("Could not open {url}: {e}");
    }
}

/// Files were opened from outside: a double-click, the Dock, the command line. The page opens them once it can, in a
/// window made for them if there is none.
pub fn open_files(app: &AppHandle, files: Vec<PathBuf>) {
    let desktop = app.state::<Desktop>();
    files.iter().for_each(|file| desktop.grants.grant(file));
    let mut waiting = lock(&desktop.waiting);
    waiting.files.extend(files);
    let window = window::main(app).filter(|_| !desktop.closing.load(Ordering::SeqCst));
    match window {
        Some(window) if waiting.page_ready => give_files(&window, &mut waiting),
        Some(_) => {}
        None => {
            drop(waiting);
            come_back(app);
        }
    }
}

fn give_files(window: &WebviewWindow, waiting: &mut Waiting) {
    for file in waiting.files.drain(..) {
        if let Err(e) = tell_page(window, "openFile", &json!(file)) {
            eprintln!("The page could not be asked to open {}: {e}", file.display());
        }
    }
}

fn page_loaded(window: &WebviewWindow) {
    let desktop = window.state::<Desktop>();
    {
        let mut waiting = lock(&desktop.waiting);
        waiting.page_ready = true;
        give_files(window, &mut waiting);
    }
    #[cfg(debug_assertions)]
    if desktop.headless {
        checks::listen(window.app_handle());
    }
    window::show(window);
    window::place_lights(window);
}

/// Quits once the window, if there is one, has closed: it may have unsaved changes to ask about.
pub fn quit(app: &AppHandle) {
    let desktop = app.state::<Desktop>();
    desktop.quitting.store(true, Ordering::SeqCst);
    if let Some(window) = window::main(app) {
        return close(&window);
    }
    // The last window may have closed a moment ago.
    let left =
        lock(&desktop.last_closed).map_or(Duration::ZERO, |at| STORAGE_WAIT.saturating_sub(at.elapsed()));
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(left);
        app.exit(0);
    });
}

/// Asks the page to close. It answers at once that it heard, then with `confirm_close` or `cancel_close` when the user
/// has decided about unsaved changes. A page that doesn't hear can be closed by force.
fn close(window: &WebviewWindow) {
    static REQUESTS: AtomicU32 = AtomicU32::new(0);
    let desktop = window.state::<Desktop>();
    if desktop.closing.load(Ordering::SeqCst) {
        return;
    }
    let request = REQUESTS.fetch_add(1, Ordering::SeqCst) + 1;
    if desktop.close_asked.compare_exchange(0, request, Ordering::SeqCst, Ordering::SeqCst).is_err() {
        return;
    }
    let late = window.clone();
    std::thread::spawn(move || {
        std::thread::sleep(CLOSE_ACK);
        let desktop = late.state::<Desktop>();
        let unheard = desktop.close_asked.compare_exchange(request, 0, Ordering::SeqCst, Ordering::SeqCst);
        if unheard.is_ok() && !desktop.closing.load(Ordering::SeqCst) {
            offer_to_force(&late);
        }
    });
    if let Err(e) = tell_page(window, "closeRequested", &Value::Null) {
        eprintln!("The page could not be asked to close: {e}");
    }
}

fn offer_to_force(window: &WebviewWindow) {
    let question = dialogs::Question {
        message: "Cellestra is not responding.",
        detail: "Closing now loses changes made since the last recovery snapshot.",
        first: "Wait",
        second: "Close Anyway",
        warning: true,
    };
    // A headless run has nobody to ask, so it closes.
    if dialogs::ask(window, &question, false) {
        window.state::<Desktop>().quitting.store(false, Ordering::SeqCst);
    } else {
        destroy(window);
    }
}

/// Closes the window for good. When the app ends with it, the page's storage gets time to reach the disk first, out of
/// sight; a Mac app that runs on needs no wait.
fn destroy(window: &WebviewWindow) {
    let desktop = window.state::<Desktop>();
    if desktop.closing.swap(true, Ordering::SeqCst) {
        return;
    }
    *lock(&desktop.watch) = None;
    *lock(&desktop.last_closed) = Some(Instant::now());
    if !desktop.app_ends_with_window() {
        let _ = window.destroy();
        return;
    }
    let _ = window.hide();
    let window = window.clone();
    std::thread::spawn(move || {
        std::thread::sleep(STORAGE_WAIT);
        let _ = window.destroy();
    });
}

/// Makes the window, unless there is one.
fn open_window(app: &AppHandle) -> tauri::Result<()> {
    if window::main(app).is_some() {
        return Ok(());
    }
    let desktop = app.state::<Desktop>();
    desktop.page_loading();
    desktop.close_asked.store(0, Ordering::SeqCst);
    desktop.closing.store(false, Ordering::SeqCst);
    let window = window::create(app)?;
    let for_events = window.clone();
    window.on_window_event(move |event| on_window_event(&for_events, event));
    Ok(())
}

/// Brings the window to the front, or a new one: the app was started again, or chosen in the Dock.
pub fn come_back(app: &AppHandle) {
    let shown = match window::main(app) {
        Some(_) if app.state::<Desktop>().headless => Ok(()),
        Some(window) => window.unminimize().and_then(|()| window.set_focus()),
        None => open_window(app),
    };
    if let Err(e) = shown {
        eprintln!("Could not show the window: {e}");
    }
}

/// The app was started again, perhaps with files: the second copy has handed over its arguments and gone.
pub fn started_again(app: &AppHandle, args: &[String], folder: &str) {
    come_back(app);
    open_files(app, files::spreadsheet_args(args.get(1..).unwrap_or_default(), Path::new(folder)));
}

fn on_window_event(window: &WebviewWindow, event: &WindowEvent) {
    let desktop = window.state::<Desktop>();
    match event {
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            close(window);
        }
        WindowEvent::Resized(_) | WindowEvent::ThemeChanged(_) | WindowEvent::Focused(true) => {
            window::place_lights(window);
        }
        WindowEvent::Focused(false) => desktop.capturing_keys.store(false, Ordering::SeqCst),
        _ => {}
    }
}

/// The page's process ended. A window that is closing goes, since there is nothing left to ask; its last recovery
/// snapshot is all there is to keep. Otherwise the page loads again and offers that snapshot.
#[cfg(target_os = "macos")]
fn page_died(webview: &tauri::Webview) {
    let app = webview.app_handle();
    let desktop = app.state::<Desktop>();
    desktop.page_loading();
    *lock(&desktop.watch) = None;
    let leaving = desktop.quitting.load(Ordering::SeqCst) || desktop.close_asked.load(Ordering::SeqCst) != 0;
    match window::main(app) {
        Some(window) if leaving => destroy(&window),
        Some(_) if desktop.closing.load(Ordering::SeqCst) => {}
        _ => window::load_again(webview),
    }
}

fn setup(
    app: &AppHandle,
    env: &paths::Env,
    args: &[String],
    headless: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    let profile = paths::profile(env, headless, &app.path().config_dir()?, || {
        let temp = std::env::temp_dir();
        paths::remove_stale_profiles(&temp, SystemTime::now());
        temp.join(format!("{}{}", paths::HEADLESS_PREFIX, std::process::id()))
    });
    std::fs::create_dir_all(&profile.folder)?;
    let desktop = Desktop::new(profile, headless);
    let files = files::spreadsheet_args(args.get(1..).unwrap_or_default(), &std::env::current_dir()?);
    files.iter().for_each(|file| desktop.grants.grant(file));
    lock(&desktop.waiting).files = files;
    app.manage(desktop);
    #[cfg(target_os = "macos")]
    {
        mac::leave_typing_alone();
        mac::save_before_terminating(app);
        key_capture::listen(app);
    }
    show_menu(app, Vec::new())?;
    open_window(app)?;
    Ok(())
}

fn on_run_event(app: &AppHandle, event: RunEvent) {
    match event {
        // `code` is None when the last window closed.
        RunEvent::ExitRequested { code: None, api, .. } => {
            if !app.state::<Desktop>().app_ends_with_window() {
                api.prevent_exit();
            }
        }
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => come_back(app),
        #[cfg(target_os = "macos")]
        RunEvent::Opened { urls } => {
            open_files(app, urls.iter().filter_map(|url| url.to_file_path().ok()).collect());
        }
        _ => {}
    }
}

/// Without this, an error on the main thread leaves a headless run waiting for good.
fn exit_on_panic() {
    let print = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |panic| {
        print(panic);
        std::process::exit(1);
    }));
}

fn main() {
    let env = std::env::vars_os()
        .filter_map(|(k, v)| Some((k.into_string().ok()?, v.into_string().ok()?)))
        .collect::<paths::Env>();
    let args = std::env::args_os().filter_map(|a| a.into_string().ok()).collect::<Vec<_>>();
    let headless = paths::is_headless(&args, &env);
    if headless {
        exit_on_panic();
        #[cfg(all(debug_assertions, target_os = "macos"))]
        mac::private_clipboards();
    }

    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        // Its own click handler would take every link and call a command the page may not: `open_link` opens them.
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        // The app builds its own menu bar; until the page sends its part, it has only the standard one.
        .enable_macos_default_menu(false);
    // A check never meets the user's running copy.
    if !headless && paths::named(&env, "CELLESTRA_USER_DATA").is_none() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, folder| {
            started_again(app, &args, &folder);
        }));
    }
    #[cfg(target_os = "macos")]
    {
        builder = builder.on_web_content_process_terminate(page_died);
    }
    builder
        .invoke_handler(tauri::generate_handler![
            documents::open_dialog,
            documents::read_file,
            documents::save_file,
            documents::save_dialog,
            documents::rename_file,
            documents::watch_file,
            #[cfg(target_os = "macos")]
            documents::dropped_path,
            #[cfg(target_os = "macos")]
            documents::print,
            #[cfg(target_os = "macos")]
            documents::export_pdf,
            set_document_state,
            set_menu,
            set_title_bar_height,
            drag_window,
            title_bar_double_click,
            #[cfg(target_os = "macos")]
            capture_keys,
            #[cfg(target_os = "macos")]
            read_clipboard,
            #[cfg(target_os = "macos")]
            write_clipboard,
            imported,
            close_heard,
            confirm_close,
            cancel_close,
        ])
        .on_menu_event(|app, event| run_menu_item(app, event.id().as_ref()))
        .setup(move |app| {
            #[cfg(target_os = "macos")]
            if headless {
                app.set_activation_policy(tauri::ActivationPolicy::Prohibited);
            }
            setup(app.handle(), &env, &args, headless)
        })
        .build(tauri::generate_context!())
        .expect("Cellestra could not start")
        .run(on_run_event);
}
