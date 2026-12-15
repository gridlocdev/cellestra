//! What only macOS needs, where Tauri has no call for it.

use base64::Engine;
use base64::prelude::BASE64_STANDARD;
use objc2::ffi::class_replaceMethod;
use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
use objc2::{MainThreadMarker, msg_send, sel};
use objc2_app_kit::{
    NSApplication, NSDocumentController, NSPasteboard, NSPasteboardNameDrag, NSPasteboardTypeString, NSView,
    NSWindow, NSWindowButton, NSWindowStyleMask,
};
use objc2_foundation::{
    NSArray, NSData, NSDictionary, NSNumber, NSPoint, NSString, NSURL, NSUserDefaults, ns_string,
};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use tauri::{AppHandle, WebviewWindow};

static APP: OnceLock<AppHandle> = OnceLock::new();

/// Quit from the Dock, logging out and shutting down all send `terminate:`, which would end the app before the page
/// has asked about unsaved changes. It goes through the app's own Quit instead.
pub fn save_before_terminating(app: &AppHandle) {
    extern "C-unwind" fn terminate(_app: &AnyObject, _command: Sel, _sender: *mut AnyObject) {
        if let Some(app) = APP.get() {
            crate::quit(app);
        }
    }
    let Some(main_thread) = MainThreadMarker::new() else { return };
    if APP.set(app.clone()).is_err() {
        return;
    }
    let shared = NSApplication::sharedApplication(main_thread);
    let class: &AnyClass = AsRef::<AnyObject>::as_ref(&*shared).class();
    // SAFETY: `terminate:` takes the sender and returns nothing (`v@:@`), as the function above does. The class is
    // the one the window library made for this app.
    unsafe {
        let imp: Imp =
            std::mem::transmute::<extern "C-unwind" fn(&AnyObject, Sel, *mut AnyObject), Imp>(terminate);
        class_replaceMethod(std::ptr::from_ref(class).cast_mut(), sel!(terminate:), imp, c"v@:@".as_ptr());
    }
}

/// Quits as the Dock does, for the checks.
#[cfg(debug_assertions)]
pub fn terminate() {
    if let Some(main_thread) = MainThreadMarker::new() {
        NSApplication::sharedApplication(main_thread).terminate(None);
    }
}

/// A cell keeps exactly what was typed: no underlines, corrections, curly quotes or long dashes. The web view would
/// otherwise follow the system's keyboard settings. These are defaults for this run, so a choice made in the Edit menu
/// still wins.
pub fn leave_typing_alone() {
    let names = [
        ns_string!("WebContinuousSpellCheckingEnabled"),
        ns_string!("WebGrammarCheckingEnabled"),
        ns_string!("WebAutomaticSpellingCorrectionEnabled"),
        ns_string!("WebAutomaticQuoteSubstitutionEnabled"),
        ns_string!("WebAutomaticDashSubstitutionEnabled"),
        ns_string!("WebAutomaticTextReplacementEnabled"),
    ];
    let values: Vec<_> = names.iter().map(|_| NSNumber::new_bool(false)).collect();
    let defaults = NSDictionary::from_retained_objects(&names, &values);
    // SAFETY: every value is a number, which a defaults domain may hold.
    unsafe {
        let _: () = msg_send![&*NSUserDefaults::standardUserDefaults(), registerDefaults: &*defaults];
    }
}

/// What a double-click on a title bar does on this Mac (System Settings > Desktop & Dock).
#[derive(Debug, PartialEq)]
pub enum TitleBarAction {
    Zoom,
    Minimize,
    Nothing,
}

pub fn title_bar_action() -> TitleBarAction {
    let action = NSUserDefaults::standardUserDefaults().stringForKey(ns_string!("AppleActionOnDoubleClick"));
    match action.map(|a| a.to_string()).as_deref() {
        Some("Minimize") => TitleBarAction::Minimize,
        Some("None") => TitleBarAction::Nothing,
        _ => TitleBarAction::Zoom,
    }
}

/// Adds a file to Open Recent in the Dock and the system's recent items.
pub fn note_recent(app: &AppHandle, file: &Path) {
    let file = file.to_string_lossy().into_owned();
    let _ = app.run_on_main_thread(move || {
        if let Some(main_thread) = MainThreadMarker::new() {
            let url = NSURL::fileURLWithPath(&NSString::from_str(&file));
            NSDocumentController::sharedDocumentController(main_thread).noteNewRecentDocumentURL(&url);
        }
    });
}

/// Runs `act` on the system's own window, on the main thread.
fn with_native(window: &WebviewWindow, act: impl FnOnce(&NSWindow) + Send + 'static) {
    let target = window.clone();
    let _ = window.run_on_main_thread(move || {
        if let Ok(pointer) = target.ns_window() {
            // SAFETY: Tauri's window is an NSWindow that lives as long as `target`, and this is the main thread.
            act(unsafe { &*pointer.cast::<NSWindow>() });
        }
    });
}

/// The dot in the close button, and the file the window stands for.
pub fn show_document(window: &WebviewWindow, edited: bool, file: Option<PathBuf>) {
    with_native(window, move |native| {
        native.setDocumentEdited(edited);
        let file = file.map(|f| f.to_string_lossy().into_owned()).unwrap_or_default();
        native.setRepresentedFilename(&NSString::from_str(&file));
    });
}

/// Where the traffic lights are, for the checks.
#[cfg(debug_assertions)]
#[derive(serde::Serialize)]
pub struct Lights {
    /// How far down the middle of the close button is.
    pub middle: f64,
    pub left: f64,
    pub edited: bool,
    pub file: String,
}

#[cfg(debug_assertions)]
pub fn lights(window: &WebviewWindow) -> Option<Lights> {
    let (sender, found) = std::sync::mpsc::channel();
    with_native(window, move |native| {
        let _ = sender.send(native.standardWindowButton(NSWindowButton::CloseButton).map(|button| {
            let place = button.convertRect_toView(button.bounds(), None);
            Lights {
                middle: native.frame().size.height - place.origin.y - place.size.height / 2.0,
                left: place.origin.x,
                edited: native.isDocumentEdited(),
                file: native.representedFilename().to_string(),
            }
        }));
    });
    found.recv().ok().flatten()
}

/// Where the close button starts in a taller bar.
const LIGHTS_LEFT: f64 = 16.0;

/// Where the system puts the traffic lights in its own title bar, which differs between versions of macOS.
#[derive(Clone, Copy)]
struct SystemBar {
    height: f64,
    left: f64,
    bottom: f64,
}

static SYSTEM_BAR: OnceLock<SystemBar> = OnceLock::new();

/// Centres the traffic lights in a title bar `height` tall, or with None puts them where the system has them, which
/// suits the page's 28 px bar. The system puts them back when the window changes size or title, so this runs again
/// after that.
pub fn place_lights(window: &WebviewWindow, height: Option<f64>) {
    with_native(window, move |native| {
        // There the system shows them in a bar of its own.
        if native.styleMask().contains(NSWindowStyleMask::FullScreen) {
            return;
        }
        let button = |which| native.standardWindowButton(which);
        let (Some(close), Some(minimize), Some(zoom)) = (
            button(NSWindowButton::CloseButton),
            button(NSWindowButton::MiniaturizeButton),
            button(NSWindowButton::ZoomButton),
        ) else {
            return;
        };
        // SAFETY: a view's superview is a view or nothing.
        let bar = unsafe { close.superview().and_then(|view| NSView::superview(&view)) };
        let Some(bar) = bar else { return };
        let (mut frame, place) = (bar.frame(), close.frame());
        let system = *SYSTEM_BAR.get_or_init(|| SystemBar {
            height: frame.size.height,
            left: place.origin.x,
            bottom: place.origin.y,
        });
        let to = height.map_or(system, |height| SystemBar {
            height,
            left: LIGHTS_LEFT,
            bottom: (height - place.size.height) / 2.0,
        });
        let gap = minimize.frame().origin.x - place.origin.x;
        frame.size.height = to.height;
        frame.origin.y = native.frame().size.height - to.height;
        bar.setFrame(frame);
        let mut left = to.left;
        for button in [close, minimize, zoom] {
            button.setFrameOrigin(NSPoint::new(left, to.bottom));
            left += gap;
        }
    });
}

/// The clipboard's text. The page's own way of reading it would ask the user with a bubble each time.
pub fn clipboard_text() -> String {
    // SAFETY: the type is a constant of the system's.
    let text = NSPasteboard::generalPasteboard().stringForType(unsafe { NSPasteboardTypeString });
    text.map(|t| t.to_string()).unwrap_or_default()
}

/// Replaces what is on the clipboard with `parts`: MIME types, each with its bytes in base64.
pub fn write_clipboard(parts: &HashMap<String, String>) -> Result<(), String> {
    let decoded = parts.iter().map(|(mime, data)| {
        let kind = match mime.as_str() {
            "text/plain" => "public.utf8-plain-text",
            "text/html" => "public.html",
            "image/png" => "public.png",
            other => return Err(format!("The clipboard does not take {other}")),
        };
        let bytes = BASE64_STANDARD.decode(data).map_err(|e| e.to_string())?;
        Ok((NSString::from_str(kind), NSData::with_bytes(&bytes)))
    });
    let decoded = decoded.collect::<Result<Vec<_>, String>>()?;
    let board = NSPasteboard::generalPasteboard();
    board.clearContents();
    for (kind, data) in decoded {
        if !board.setData_forType(Some(&data), &kind) {
            return Err("The clipboard could not be written".into());
        }
    }
    Ok(())
}

/// The files of the drag that just ended over the window.
pub fn dropped_files() -> Vec<PathBuf> {
    // SAFETY: the name is a constant of the system's.
    let board = NSPasteboard::pasteboardWithName(unsafe { NSPasteboardNameDrag });
    let items = board.pasteboardItems().unwrap_or_default();
    let urls = items.iter().filter_map(|item| item.stringForType(ns_string!("public.file-url")));
    let files = urls.filter_map(|url| NSURL::URLWithString(&url)?.filePathURL()?.path());
    files.map(|path| PathBuf::from(path.to_string())).collect()
}

/// Clipboards of their own for a headless run: it must neither read nor change the user's.
#[cfg(debug_assertions)]
pub fn private_clipboards() {
    use objc2::rc::Retained;
    use objc2_app_kit::NSPasteboardNameGeneral;
    static BY_NAME: OnceLock<Imp> = OnceLock::new();
    type ByName = extern "C-unwind" fn(&AnyClass, Sel, &NSString) -> *mut NSPasteboard;

    extern "C-unwind" fn by_name(class: &AnyClass, command: Sel, name: &NSString) -> *mut NSPasteboard {
        // SAFETY: both names are constants of the system's, and the method has the signature of `ByName`.
        let (shared, real) = unsafe {
            let shared = name == NSPasteboardNameGeneral || name == NSPasteboardNameDrag;
            (shared, std::mem::transmute::<Imp, ByName>(*BY_NAME.get().expect("set before it is replaced")))
        };
        if !shared {
            return real(class, command, name);
        }
        let own = NSString::from_str(&format!("cellestra-check-{}-{name}", std::process::id()));
        real(class, command, &own)
    }
    extern "C-unwind" fn general(class: &AnyClass, _command: Sel) -> *mut NSPasteboard {
        // SAFETY: the name is a constant of the system's.
        by_name(class, sel!(pasteboardWithName:), unsafe { NSPasteboardNameGeneral })
    }

    let class = objc2::class!(NSPasteboard);
    let meta = std::ptr::from_ref(class.metaclass()).cast_mut();
    // SAFETY: the replacements have the signatures of the class methods they stand in for (`@@:@` and `@@:`), and
    // nothing has used a clipboard yet.
    unsafe {
        let real = class.metaclass().instance_method(sel!(pasteboardWithName:)).expect("a system method");
        BY_NAME.set(real.implementation()).expect("called once");
        class_replaceMethod(
            meta,
            sel!(pasteboardWithName:),
            std::mem::transmute::<ByName, Imp>(by_name),
            c"@@:@".as_ptr(),
        );
        let general = general as extern "C-unwind" fn(&AnyClass, Sel) -> *mut NSPasteboard;
        class_replaceMethod(
            meta,
            sel!(generalPasteboard),
            std::mem::transmute::<extern "C-unwind" fn(&AnyClass, Sel) -> *mut NSPasteboard, Imp>(general),
            c"@@:".as_ptr(),
        );
    }
    let board: Retained<NSPasteboard> = NSPasteboard::generalPasteboard();
    assert!(
        board.name().to_string().starts_with("cellestra-check-"),
        "a headless run must not use the clipboard"
    );
}

/// What is on the run's own clipboard: the text, and whether there is a picture.
#[cfg(debug_assertions)]
pub fn clipboard_parts() -> serde_json::Value {
    let board = NSPasteboard::generalPasteboard();
    let png = board.dataForType(ns_string!("public.png")).map(|data| data.to_vec());
    let picture = png.is_some_and(|png| png.starts_with(b"\x89PNG"));
    serde_json::json!({ "text": clipboard_text(), "picture": picture })
}

/// Puts files on the run's own drag clipboard, as a drag from the Finder does.
#[cfg(debug_assertions)]
pub fn drag_files(files: &[&str]) {
    use objc2::runtime::ProtocolObject;
    use objc2_app_kit::NSPasteboardWriting;
    // SAFETY: the name is a constant of the system's.
    let board = NSPasteboard::pasteboardWithName(unsafe { NSPasteboardNameDrag });
    board.clearContents();
    let urls: Vec<_> = files
        .iter()
        .map(|file| {
            ProtocolObject::<dyn NSPasteboardWriting>::from_retained(NSURL::fileURLWithPath(
                &NSString::from_str(file),
            ))
        })
        .collect();
    board.writeObjects(&NSArray::from_retained_slice(&urls));
}
