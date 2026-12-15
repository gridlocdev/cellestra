//! How automated checks drive a headless run (debug builds only): each line on stdin is a request,
//! `{"id":1,"op":"eval","arg":"1+1"}`, and each line on stdout its answer, `{"id":1,"value":2}`.

use serde_json::{Value, json};
use std::io::{BufRead, Write, stdin, stdout};
use std::sync::Once;
use std::sync::atomic::{AtomicU32, Ordering};
use tauri::{AppHandle, Manager};

use crate::dialogs::Answer;
use crate::{Desktop, lock, menu, run_menu_item, window};

fn answer(id: &Value, result: Result<Value, String>) {
    let line = match result {
        Ok(value) => json!({ "id": id, "value": value }),
        Err(error) => json!({ "id": id, "error": error }),
    };
    let mut out = stdout().lock();
    let _ = writeln!(out, "{line}").and_then(|()| out.flush());
}

/// How many times a page has loaded: a window made again loads its own.
static LOADS: AtomicU32 = AtomicU32::new(0);

/// Reads requests until stdin closes, which ends the run, so a check that dies leaves no app behind. Called when the
/// page has loaded: the web view drops the answers to scripts it is sent before that.
pub fn listen(app: &AppHandle) {
    LOADS.fetch_add(1, Ordering::SeqCst);
    static STARTED: Once = Once::new();
    STARTED.call_once(|| spawn_listener(app.clone()));
}

fn spawn_listener(app: AppHandle) {
    std::thread::spawn(move || {
        for line in stdin().lock().lines().map_while(Result::ok) {
            let request: Value = serde_json::from_str(&line).unwrap_or_default();
            let id = request["id"].clone();
            let arg = request["arg"].as_str().unwrap_or_default().to_string();
            // Something for the main thread to do, answered once it is done.
            let on_main = |act: Box<dyn FnOnce(&AppHandle) -> Value + Send>| {
                let (app_, id) = (app.clone(), id.clone());
                let _ = app.run_on_main_thread(move || answer(&id, Ok(act(&app_))));
            };
            match request["op"].as_str() {
                Some("eval") => evaluate(&app, id, &arg),
                #[cfg(target_os = "macos")]
                Some("snapshot") => snapshot(&app, id, arg.into()),
                #[cfg(target_os = "macos")]
                Some("mouse") => mouse(&app, id, &arg),
                #[cfg(target_os = "macos")]
                Some("key") => key(&app, id, &arg),
                #[cfg(target_os = "macos")]
                Some("edit") => edit(&app, id, &arg),
                #[cfg(target_os = "macos")]
                Some("terminate") => on_main(Box::new(|_| {
                    crate::mac::terminate();
                    Value::Null
                })),
                // Chosen in the Dock.
                Some("come-back") => on_main(Box::new(|app| {
                    crate::come_back(app);
                    Value::Null
                })),
                // A double-click on files in the Finder, as the system tells the app.
                Some("open-files") => on_main(Box::new(move |app| {
                    crate::open_files(app, arg.lines().map(Into::into).collect());
                    Value::Null
                })),
                // The app was started a second time: the folder, then its arguments.
                Some("start-again") => on_main(Box::new(move |app| {
                    let mut lines = arg.lines().map(String::from);
                    let folder = lines.next().unwrap_or_default();
                    let args: Vec<_> = std::iter::once("cellestra".into()).chain(lines).collect();
                    crate::started_again(app, &args, &folder);
                    Value::Null
                })),
                // The run's own clipboards (mac.rs), never the user's.
                #[cfg(target_os = "macos")]
                Some("clipboard") => on_main(Box::new(|_| crate::mac::clipboard_parts())),
                #[cfg(target_os = "macos")]
                Some("set-clipboard") => on_main(Box::new(move |_| {
                    let data = base64::Engine::encode(&base64::prelude::BASE64_STANDARD, arg);
                    json!(crate::mac::write_clipboard(&[("text/plain".into(), data)].into()).is_ok())
                })),
                #[cfg(target_os = "macos")]
                Some("drag") => on_main(Box::new(move |_| {
                    crate::mac::drag_files(&arg.lines().collect::<Vec<_>>());
                    Value::Null
                })),
                Some(op) => answer(&id, native(&app, op, &arg)),
                None => answer(&id, Err("No op.".into())),
            }
        }
        app.exit(0);
    });
}

fn evaluate(app: &AppHandle, id: Value, script: &str) {
    let Some(window) = window::main(app) else { return answer(&id, Err("No window.".into())) };
    let reply_id = id.clone();
    let sent = window.eval_with_callback(script, move |json| {
        answer(&reply_id, Ok(serde_json::from_str(&json).unwrap_or_default()));
    });
    if let Err(e) = sent {
        answer(&id, Err(e.to_string()));
    }
}

fn native(app: &AppHandle, op: &str, arg: &str) -> Result<Value, String> {
    let desktop = app.state::<Desktop>();
    let failed = |e: tauri::Error| e.to_string();
    match op {
        // As a click does: the system flips the tick, then the app hears about it.
        "click" => {
            if let Some(item) = menu::checkbox(app, arg) {
                item.set_checked(!item.is_checked().map_err(failed)?).map_err(failed)?;
            }
            run_menu_item(app, arg);
            return Ok(Value::Null);
        }
        "loads" => return Ok(json!(LOADS.load(Ordering::SeqCst))),
        "has-window" => return Ok(json!(window::main(app).is_some())),
        // The app goes on without its window, as it does on a Mac when it isn't headless.
        "outlive-window" => {
            desktop.outlives_window.store(true, Ordering::SeqCst);
            return Ok(Value::Null);
        }
        // The answer for the next dialog: a path, or "yes" for a question.
        "answer" => {
            let given = if arg == "yes" { Answer::Yes } else { Answer::File(arg.into()) };
            lock(&desktop.log).answers.push(given);
            return Ok(Value::Null);
        }
        "panic" => {
            let fail = || panic!("a deliberate error from the check");
            if arg == "main" {
                app.run_on_main_thread(fail).map_err(failed)?;
            } else {
                std::thread::spawn(fail);
            }
            return Ok(Value::Null);
        }
        _ => {}
    }
    let window = window::main(app).ok_or("No window.")?;
    match op {
        "window" => {
            let scale = window.scale_factor().map_err(failed)?;
            let size = window.outer_size().map_err(failed)?.to_logical::<f64>(scale);
            #[cfg(target_os = "macos")]
            let lights = crate::mac::lights(&window).ok_or("No traffic lights.")?;
            #[cfg(not(target_os = "macos"))]
            let lights = json!({});
            Ok(json!({
                "lights": lights,
                "title": window.title().map_err(failed)?,
                "visible": window.is_visible().map_err(failed)?,
                "width": size.width, "height": size.height,
            }))
        }
        "resize" => {
            let width = arg.parse().map_err(|_| "No width.")?;
            window.set_size(tauri::LogicalSize::new(width, 820.0)).map_err(failed)?;
            Ok(Value::Null)
        }
        "log" => Ok(json!(*lock(&desktop.log))),
        "menu" => menu_labels(app),
        "checked" => Ok(json!(menu::checkbox(app, arg).and_then(|item| item.is_checked().ok()))),
        "close" => {
            window.close().map_err(failed)?;
            Ok(Value::Null)
        }
        #[cfg(target_os = "macos")]
        "crash" => window.with_webview(end_page).map(|()| Value::Null).map_err(failed),
        _ => Err(format!("Unknown op {op}.")),
    }
}

/// The menu bar: each menu's label with its items' labels.
fn menu_labels(app: &AppHandle) -> Result<Value, String> {
    use tauri::menu::MenuItemKind;
    let label = |item: &MenuItemKind<tauri::Wry>| match item {
        MenuItemKind::MenuItem(i) => i.text(),
        MenuItemKind::Submenu(i) => i.text(),
        MenuItemKind::Predefined(i) => i.text(),
        MenuItemKind::Check(i) => i.text(),
        MenuItemKind::Icon(i) => i.text(),
    };
    let menus = app.menu().ok_or("No menu.")?.items().map_err(|e| e.to_string())?;
    let bar = menus.iter().filter_map(|m| m.as_submenu()).map(|menu| {
        let items = menu.items()?.iter().map(label).collect::<tauri::Result<Vec<_>>>()?;
        Ok(json!({ "menu": menu.text()?, "items": items }))
    });
    bar.collect::<tauri::Result<Vec<_>>>().map(Value::from).map_err(|e| e.to_string())
}

/// Presses a key ("code,letter", with ⌘ held unless a third part says otherwise) the way the system hands one to the
/// app: the page first, then the menu bar. While the app holds keys back, it goes past the app's own watcher.
#[cfg(target_os = "macos")]
fn key(app: &AppHandle, id: Value, arg: &str) {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSApplication, NSEvent, NSEventModifierFlags, NSEventType, NSResponder};
    use objc2_foundation::{NSPoint, NSString};
    let parts: Vec<String> = arg.split(',').map(String::from).collect();
    let (Some(code), Some(letter)) = (parts.first().and_then(|c| c.parse().ok()), parts.get(1).cloned())
    else {
        return answer(&id, Err("No key.".into()));
    };
    let flags = if parts.len() > 2 { NSEventModifierFlags::empty() } else { NSEventModifierFlags::Command };
    let Some(window) = window::main(app) else { return answer(&id, Err("No window.".into())) };
    let capturing = app.state::<Desktop>().capturing_keys.load(std::sync::atomic::Ordering::SeqCst);
    let reply_id = id.clone();
    let asked = window.with_webview(move |webview| {
        // SAFETY: Tauri hands over its WKWebView on the main thread, inside its window.
        let view = unsafe { &*webview.inner().cast::<objc2_web_kit::WKWebView>() };
        let Some(native) = view.window() else { return answer(&reply_id, Err("No window.".into())) };
        let responder: &NSResponder = view;
        native.makeFirstResponder(Some(responder));
        let text = NSString::from_str(&letter);
        let now = objc2_foundation::NSProcessInfo::processInfo().systemUptime();
        let event = NSEvent::keyEventWithType_location_modifierFlags_timestamp_windowNumber_context_characters_charactersIgnoringModifiers_isARepeat_keyCode(
            NSEventType::KeyDown, NSPoint::ZERO, flags, now, native.windowNumber(), None, &text, &text, false, code,
        );
        let (Some(event), Some(main)) = (event, MainThreadMarker::new()) else { return };
        if capturing {
            // Only what comes off the app's queue passes its key watchers.
            NSApplication::sharedApplication(main).postEvent_atStart(&event, false);
        } else if flags.is_empty() {
            // Without a window in front, which a headless run never has, the app has nowhere to send it.
            view.keyDown(&event);
        } else {
            native.performKeyEquivalent(&event);
        }
        answer(&reply_id, Ok(Value::Null));
    });
    if let Err(e) = asked {
        answer(&id, Err(e.to_string()));
    }
}

/// Chooses Cut, Copy or Paste in the Edit menu ("copy"), some time after opening it. Answers whether the item was
/// enabled; one that is dimmed does nothing. The web view says yes at once and dims the item when the page has answered.
#[cfg(target_os = "macos")]
fn edit(app: &AppHandle, id: Value, arg: &str) {
    use objc2::rc::Retained;
    use objc2::{MainThreadOnly, msg_send, sel};
    use objc2_app_kit::{NSMenuItem, NSResponder};
    use std::cell::RefCell;
    thread_local! {
        static ITEM: RefCell<Option<Retained<NSMenuItem>>> = const { RefCell::new(None) };
    }
    let action = match arg {
        "cut" => sel!(cut:),
        "copy" => sel!(copy:),
        "paste" => sel!(paste:),
        _ => return answer(&id, Err("No such item.".into())),
    };
    let Some(window) = window::main(app) else { return answer(&id, Err("No window.".into())) };
    let opened = window.with_webview(move |webview| {
        // SAFETY: Tauri hands over its WKWebView on the main thread, inside its window.
        let view = unsafe { &*webview.inner().cast::<objc2_web_kit::WKWebView>() };
        let responder: &NSResponder = view;
        if let Some(native) = view.window() {
            native.makeFirstResponder(Some(responder));
        }
        let item = NSMenuItem::new(view.mtm());
        // SAFETY: the web view has these three actions and answers for them, as the menu bar asks it.
        unsafe {
            item.setAction(Some(action));
            let enabled: bool = msg_send![view, validateUserInterfaceItem: &*item];
            item.setEnabled(enabled);
        }
        ITEM.set(Some(item));
    });
    std::thread::sleep(std::time::Duration::from_millis(300));
    let reply_id = id.clone();
    let chosen = window.with_webview(move |webview| {
        // SAFETY: as above.
        let view = unsafe { &*webview.inner().cast::<objc2_web_kit::WKWebView>() };
        let item = ITEM.take().filter(|item| item.isEnabled());
        if let Some(item) = &item {
            // SAFETY: as above.
            let _: () = unsafe { msg_send![view, performSelector: action, withObject: &**item] };
        }
        answer(&reply_id, Ok(json!(item.is_some())));
    });
    if let Err(e) = opened.and(chosen) {
        answer(&id, Err(e.to_string()));
    }
}

/// Clicks the page at "x,y" as the mouse does, with ⌘ held if a third part says so. A script's click isn't a user's, so it can't open a link.
#[cfg(target_os = "macos")]
fn mouse(app: &AppHandle, id: Value, arg: &str) {
    use objc2_app_kit::{NSEvent, NSEventModifierFlags, NSEventType, NSResponder};
    use objc2_foundation::NSPoint;
    let parts: Vec<&str> = arg.split(',').collect();
    let part = |at: usize| parts.get(at)?.parse::<f64>().ok();
    let place = part(0).zip(part(1));
    let flags = if parts.len() > 2 { NSEventModifierFlags::Command } else { NSEventModifierFlags::empty() };
    let (Some(window), Some((x, y))) = (window::main(app), place) else {
        return answer(&id, Err("No window or place.".into()));
    };
    let reply_id = id.clone();
    let asked = window.with_webview(move |webview| {
        // SAFETY: Tauri hands over its WKWebView on the main thread, inside its window.
        let view = unsafe { &*webview.inner().cast::<objc2_web_kit::WKWebView>() };
        let at = view.convertPoint_toView(NSPoint::new(x, y), None);
        let number = view.window().map_or(0, |w| w.windowNumber());
        for kind in [NSEventType::LeftMouseDown, NSEventType::LeftMouseUp] {
            let event = NSEvent::mouseEventWithType_location_modifierFlags_timestamp_windowNumber_context_eventNumber_clickCount_pressure(
                kind, at, flags, 0.0, number, None, 0, 1, 1.0,
            );
            let Some(event) = event else { return answer(&reply_id, Err("No event.".into())) };
            let responder: &NSResponder = view;
            if kind == NSEventType::LeftMouseDown { responder.mouseDown(&event) } else { responder.mouseUp(&event) }
        }
        answer(&reply_id, Ok(Value::Null));
    });
    if let Err(e) = asked {
        answer(&id, Err(e.to_string()));
    }
}

/// Ends the page's process, as the system may on a busy Mac.
#[cfg(target_os = "macos")]
pub fn end_page(webview: tauri::webview::PlatformWebview) {
    // SAFETY: Tauri hands over its WKWebView on the main thread, and the process is this view's own.
    let pid: i32 = unsafe {
        let view = &*webview.inner().cast::<objc2_web_kit::WKWebView>();
        objc2::msg_send![view, _webProcessIdentifier]
    };
    // 0 and below would reach other processes.
    if pid > 1 {
        let _ = std::process::Command::new("/bin/kill").args(["-9", &pid.to_string()]).status();
    }
}

/// Saves a PNG of the page, which the web view can draw without the window being on the screen.
#[cfg(target_os = "macos")]
fn snapshot(app: &AppHandle, id: Value, file: std::path::PathBuf) {
    use block2::RcBlock;
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
    use objc2_foundation::{NSDictionary, NSError};
    let Some(window) = window::main(app) else { return answer(&id, Err("No window.".into())) };
    let reply_id = id.clone();
    let asked = window.with_webview(move |webview| {
        let done = RcBlock::new(move |image: *mut NSImage, _error: *mut NSError| {
            // SAFETY: WebKit passes an image or null, valid during this call, on the main thread.
            let png = unsafe { image.as_ref() }
                .and_then(|image| image.TIFFRepresentation())
                .and_then(|tiff| NSBitmapImageRep::imageRepWithData(&tiff))
                .and_then(|rep| unsafe {
                    rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new())
                });
            let saved = png.ok_or("No picture.".to_string()).and_then(|png| {
                std::fs::write(&file, png.to_vec()).map(|()| Value::Null).map_err(|e| e.to_string())
            });
            answer(&reply_id, saved);
        });
        // SAFETY: Tauri hands over its WKWebView on the main thread.
        unsafe {
            let view = &*webview.inner().cast::<objc2_web_kit::WKWebView>();
            view.takeSnapshotWithConfiguration_completionHandler(None, &done);
        }
    });
    if let Err(e) = asked {
        answer(&id, Err(e.to_string()));
    }
}
