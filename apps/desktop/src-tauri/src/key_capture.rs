//! The Keyboard Shortcuts lookup: while it is on, keys go to the page and not to the menu bar, so ⌘Q is looked up and
//! not run. Escape turns it off here too, so a page that stopped answering can't keep the keyboard.

use block2::RcBlock;
use objc2::MainThreadMarker;
use objc2_app_kit::{NSEvent, NSEventMask};
use std::cell::Cell;
use std::ptr::NonNull;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Manager, WebviewWindow};

use crate::Desktop;

/// The number of the Escape key.
const ESCAPE: u16 = 53;

#[derive(Debug, PartialEq)]
enum Action {
    /// The key goes on as usual.
    Pass,
    /// The key goes on, and the capture ends.
    Release,
    /// The page gets the key, and the menu bar doesn't.
    Hold,
}

/// `again` is a key the page was already given and didn't want: the web view sends it round once more.
fn action(on: bool, key: u16, again: bool) -> Action {
    match key {
        _ if !on || again => Action::Pass,
        ESCAPE => Action::Release,
        _ => Action::Hold,
    }
}

/// Starts looking at the app's key presses. Nothing is held until `set`.
pub fn listen(app: &AppHandle) {
    let app = app.clone();
    let last = Cell::new(0.0);
    let look = RcBlock::new(move |event: NonNull<NSEvent>| -> *mut NSEvent {
        // SAFETY: the system passes a key event that is valid during this call, on the main thread.
        let key = unsafe { event.as_ref() };
        let capturing = &app.state::<Desktop>().capturing_keys;
        match action(capturing.load(Ordering::SeqCst), key.keyCode(), key.timestamp() == last.get()) {
            Action::Pass => event.as_ptr(),
            Action::Release => {
                capturing.store(false, Ordering::SeqCst);
                event.as_ptr()
            }
            Action::Hold => {
                last.set(key.timestamp());
                give_page(key);
                std::ptr::null_mut()
            }
        }
    });
    // SAFETY: the block returns the event it was given or null.
    let monitor =
        unsafe { NSEvent::addLocalMonitorForEventsMatchingMask_handler(NSEventMask::KeyDown, &look) };
    // It stays for as long as the app runs.
    std::mem::forget(monitor);
}

/// Hands the key to what has the keyboard in its window, the web view, past the menu bar.
fn give_page(key: &NSEvent) {
    let window = MainThreadMarker::new().and_then(|main| key.window(main));
    if let Some(view) = window.and_then(|window| window.firstResponder()) {
        view.keyDown(key);
    }
}

/// Turns the capture on or off. It never starts for a window in the background.
pub fn set(window: &WebviewWindow, capturing: &AtomicBool, on: bool, headless: bool) {
    let in_front = headless || window.is_focused().unwrap_or(false);
    capturing.store(on && in_front, Ordering::SeqCst);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_are_held_only_while_capturing_and_escape_always_gets_out() {
        const Q: u16 = 12;
        assert_eq!(action(false, Q, false), Action::Pass);
        assert_eq!(action(true, Q, false), Action::Hold);
        assert_eq!(action(true, ESCAPE, false), Action::Release);
        assert_eq!(action(true, Q, true), Action::Pass);
    }
}
