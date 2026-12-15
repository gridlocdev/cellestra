//! The app's one window.

use std::sync::atomic::Ordering;
use std::time::Duration;
use tauri::utils::config::BackgroundThrottlingPolicy;
use tauri::webview::{Color, NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, LogicalSize, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::{Desktop, electron_import, open_link, page_loaded};

const LABEL: &str = "main";
const SIZE: (f64, f64) = (1280.0, 820.0);
const MIN_SIZE: (f64, f64) = (640.0, 400.0);
/// Shown until the page has drawn.
const BACKGROUND: Color = Color(0x1e, 0x1e, 0x1e, 0xff);

/// A window that is never shown draws no frames, so a check's page gets them from a timer, and it counts as hidden,
/// which the page takes for "nobody is looking".
const HEADLESS_VIEW: &str = "Object.defineProperty(Document.prototype, 'hidden', { get: () => false });
Object.defineProperty(Document.prototype, 'visibilityState', { get: () => 'visible' });
globalThis.requestAnimationFrame = (fn) => setTimeout(() => fn(performance.now()), 16);
globalThis.cancelAnimationFrame = clearTimeout;";

pub fn main(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(LABEL)
}

/// The page's own address: `tauri://localhost` on macOS and Linux, `http://tauri.localhost` on Windows. There the page
/// also prints from a frame of its own.
fn is_own_page(url: &tauri::Url) -> bool {
    url.scheme() == "tauri"
        || (cfg!(windows) && url.host_str() == Some("tauri.localhost"))
        || (cfg!(not(target_os = "macos")) && url.scheme() == "about")
}

/// What the page is told about the app (bridge.js). `<` is escaped, so nothing in it can end a script.
fn bridge(desktop: &Desktop) -> String {
    let imported = electron_import::old_storage(&desktop.profile.folder);
    let platform = match std::env::consts::OS {
        "macos" => "darwin",
        "windows" => "win32",
        other => other,
    };
    let host = serde_json::json!({ "platform": platform, "imported": imported }).to_string();
    include_str!("bridge.js").replace("__HOST__", &host.replace('<', "\\u003c"))
}

/// Makes the window. It stays hidden until the page has loaded, so nobody sees it empty.
pub fn create(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let desktop = app.state::<Desktop>();
    let links = app.clone();
    let mut builder = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html".into()))
        .title("Cellestra")
        .inner_size(SIZE.0, SIZE.1)
        .min_inner_size(MIN_SIZE.0, MIN_SIZE.1)
        .center()
        .visible(false)
        .background_color(BACKGROUND)
        // Auto-save and the recovery snapshots keep time while another window covers this one.
        .background_throttling(BackgroundThrottlingPolicy::Disabled)
        .initialization_script(bridge(&desktop))
        .initialization_script(if desktop.headless { HEADLESS_VIEW } else { "" })
        // Files are dropped on the page.
        .disable_drag_drop_handler()
        // Every page in the window is the app's own.
        .on_navigation(is_own_page)
        .on_new_window(move |url, _| {
            open_link(&links, &url);
            NewWindowResponse::Deny
        })
        .on_page_load(|window, load| match load.event() {
            PageLoadEvent::Started => {
                let desktop = window.state::<Desktop>();
                desktop.page_loading();
            }
            PageLoadEvent::Finished => page_loaded(&window),
        });
    if desktop.headless {
        builder = builder.focused(false);
    }
    if desktop.profile.overridden {
        builder = check_storage(builder, &desktop.profile.folder);
    }
    #[cfg(target_os = "macos")]
    {
        // The page's top row is the title bar, around the traffic lights.
        builder = builder
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true)
            .accept_first_mouse(false);
    }
    let window = builder.build()?;
    // On some versions of macOS a new window comes out a point larger than asked.
    window.set_size(LogicalSize::new(SIZE.0, SIZE.1))?;
    Ok(window)
}

type Builder<'a> = WebviewWindowBuilder<'a, tauri::Wry, AppHandle>;

/// The page's storage for a check's own profile, apart from the user's: named for the profile's folder, or gone when
/// the run ends if the run made its own.
#[cfg(target_os = "macos")]
fn check_storage<'a>(builder: Builder<'a>, folder: &std::path::Path) -> Builder<'a> {
    use sha2::{Digest, Sha256};
    if std::env::var_os("CELLESTRA_USER_DATA").is_none() {
        return builder.incognito(true);
    }
    let hash = Sha256::digest(folder.to_string_lossy().as_bytes());
    builder.profile_identifier(std::array::from_fn(|i| hash[i]))
}

#[cfg(not(target_os = "macos"))]
fn check_storage<'a>(builder: Builder<'a>, folder: &std::path::Path) -> Builder<'a> {
    builder.data_directory(folder.join("WebView"))
}

/// Loads the page again after its process ended. A plain reload does nothing when the process never got to load a page,
/// as on a very busy Mac, and the window, which waits for the page, would never show.
#[cfg(target_os = "macos")]
pub fn load_again(webview: &tauri::Webview) {
    let webview = webview.clone();
    std::thread::spawn(move || {
        // Not at once, so a process that keeps ending doesn't keep the Mac busy.
        std::thread::sleep(Duration::from_millis(500));
        let page = tauri::Url::parse("tauri://localhost").expect("a fixed address");
        if let Err(e) = webview.navigate(page) {
            eprintln!("Could not load the page again: {e}");
        }
    });
}

/// Shows the window the first time its page has loaded.
pub fn show(window: &WebviewWindow) {
    if window.state::<Desktop>().headless || window.is_visible().unwrap_or(false) {
        return;
    }
    if let Err(e) = window.show().and_then(|()| window.set_focus()) {
        eprintln!("Could not show the window: {e}");
    }
}

pub fn toggle_maximized(window: &WebviewWindow) -> tauri::Result<()> {
    if window.is_maximized()? { window.unmaximize() } else { window.maximize() }
}

/// What the system's own title bar does on a double-click.
pub fn title_bar_double_click(window: &WebviewWindow) -> tauri::Result<()> {
    if window.is_fullscreen()? {
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    match crate::mac::title_bar_action() {
        crate::mac::TitleBarAction::Minimize => return window.minimize(),
        crate::mac::TitleBarAction::Nothing => return Ok(()),
        crate::mac::TitleBarAction::Zoom => {}
    }
    toggle_maximized(window)
}

/// The page's title bar when it is as tall as the system's own.
pub const SYSTEM_BAR: u8 = 28;

/// The system puts the traffic lights back where it wants them now and then.
pub fn place_lights(window: &WebviewWindow) {
    let height = window.state::<Desktop>().bar_height.load(Ordering::SeqCst);
    #[cfg(target_os = "macos")]
    if height != 0 {
        crate::mac::place_lights(window, (height != SYSTEM_BAR).then_some(f64::from(height)));
    }
    #[cfg(not(target_os = "macos"))]
    let _ = height;
}
