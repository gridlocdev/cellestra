//! Printing and Export PDF: a web view that is never shown lays out the page's print document, and the system's print
//! dialog prints it or its pages are saved as a PDF.

use objc2::rc::Retained;
use objc2::runtime::{AnyObject, NSObject};
use objc2::{AnyThread, DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send, sel};
use objc2_app_kit::{
    NSBackingStoreType, NSPaperOrientation, NSPrintInfo, NSPrintJobSavingURL, NSPrintOperation,
    NSPrintSaveJob, NSPrintSpoolJob, NSWindow, NSWindowStyleMask,
};
use objc2_foundation::{NSPoint, NSRect, NSSize, NSString, NSURL};
use objc2_web_kit::{WKWebView, WKWebViewConfiguration};
use serde::Deserialize;
use std::cell::RefCell;
use std::ffi::c_void;
use std::path::Path;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::time::{Duration, Instant};
use tauri::{AppHandle, WebviewWindow};

/// How long the print document may take to load. It is all in one piece, so this is for a process that died.
const LOAD_WAIT: Duration = Duration::from_secs(60);
const LOAD_POLL: Duration = Duration::from_millis(20);
const POINTS_PER_MM: f64 = 72.0 / 25.4;
/// Larger than any paper, in mm.
const LARGEST_MM: f64 = 5000.0;

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
pub struct Margins {
    top: f64,
    right: f64,
    bottom: f64,
    left: f64,
}

/// The paper, in mm.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
pub struct Paper {
    width: f64,
    height: f64,
    #[serde(default)]
    margins: Margins,
}

impl Paper {
    /// The same, or A4 when the page asked for something that is no paper.
    pub fn sound(self) -> Self {
        let fits = |margin: f64, side: f64| (0.0..side / 2.0).contains(&margin);
        let Margins { top, right, bottom, left } = self.margins;
        let paper = (1.0..LARGEST_MM).contains(&self.width) && (1.0..LARGEST_MM).contains(&self.height);
        let margins = fits(top, self.height)
            && fits(bottom, self.height)
            && fits(left, self.width)
            && fits(right, self.width);
        if paper && margins {
            self
        } else {
            Self { width: 210.0, height: 297.0, margins: Margins::default() }
        }
    }
}

/// The hidden window with the print document, on the main thread.
struct Job {
    window: Retained<NSWindow>,
    view: Retained<WKWebView>,
    done: Retained<Done>,
}

thread_local! {
    static JOB: RefCell<Option<Job>> = const { RefCell::new(None) };
}

define_class!(
    /// Hears how the print ended.
    #[unsafe(super(NSObject))]
    #[thread_kind = AnyThread]
    #[ivars = Sender<bool>]
    struct Done;

    impl Done {
        #[unsafe(method(printOperationDidRun:success:contextInfo:))]
        fn did_run(&self, _operation: &NSPrintOperation, success: bool, _context: *mut c_void) {
            let _ = self.ivars().send(success);
        }
    }
);

impl Done {
    fn new(sender: Sender<bool>) -> Retained<Self> {
        let this = Self::alloc().set_ivars(sender);
        // SAFETY: NSObject's `init` takes nothing.
        unsafe { msg_send![super(this), init] }
    }
}

/// Runs `act` on the main thread and waits for what it returns.
fn on_main<T: Send + 'static>(
    app: &AppHandle,
    act: impl FnOnce(MainThreadMarker) -> T + Send + 'static,
) -> Result<T, String> {
    let (sender, done) = channel();
    let run = move || {
        let _ = sender.send(act(MainThreadMarker::new().expect("the main thread")));
    };
    app.run_on_main_thread(run).map_err(|e| e.to_string())?;
    done.recv().map_err(|_| "The app is closing".into())
}

/// Prints `html` through the system's dialog on `window`; false when the user cancels.
pub fn print(window: &WebviewWindow, app: &AppHandle, html: String, paper: Paper) -> Result<bool, String> {
    let owner = window.clone();
    run(app, html, paper, move |job, info| {
        info.setJobDisposition(
            // SAFETY: a constant of the system's.
            unsafe { NSPrintSpoolJob },
        );
        // SAFETY: Tauri's window is an NSWindow that lives as long as `owner`, and this is the main thread.
        let on = owner.ns_window().ok().map(|pointer| unsafe { &*pointer.cast::<NSWindow>() });
        start(job, info, on.unwrap_or(&job.window), true);
    })
}

/// Writes `html` as a PDF to `file`.
pub fn save_pdf(app: &AppHandle, html: String, paper: Paper, file: &Path) -> Result<(), String> {
    let path = file.to_string_lossy().into_owned();
    let saved = run(app, html, paper, move |job, info| {
        let url = NSURL::fileURLWithPath(&NSString::from_str(&path));
        // SAFETY: the dictionary takes any object under its own keys; this key's is the URL to save to.
        unsafe {
            info.setJobDisposition(NSPrintSaveJob);
            info.dictionary().insert(NSPrintJobSavingURL, AsRef::<AnyObject>::as_ref(&*url));
        }
        start(job, info, &job.window, false);
    })?;
    if saved { Ok(()) } else { Err("The PDF could not be made".into()) }
}

fn run(
    app: &AppHandle,
    html: String,
    paper: Paper,
    start: impl FnOnce(&Job, &NSPrintInfo) + Send + 'static,
) -> Result<bool, String> {
    let (sender, done) = channel();
    if !on_main(app, move |main| load(main, &html, sender))? {
        return Err("Something is being printed already".into());
    }
    let result = wait_and_start(app, paper, start, &done);
    on_main(app, |_| JOB.take().map(|job| job.window.close()))?;
    result
}

/// Puts the document into a web view that runs no scripts. False when there is another print job.
fn load(main: MainThreadMarker, html: &str, sender: Sender<bool>) -> bool {
    if JOB.with_borrow(Option::is_some) {
        return false;
    }
    let frame = NSRect::new(NSPoint::ZERO, NSSize::new(800.0, 600.0));
    // SAFETY: plain calls on the main thread; the window isn't released by closing, only with `Job`.
    let (window, view) = unsafe {
        let settings = WKWebViewConfiguration::new(main);
        settings.defaultWebpagePreferences().setAllowsContentJavaScript(false);
        let view = WKWebView::initWithFrame_configuration(WKWebView::alloc(main), frame, &settings);
        let window = NSWindow::initWithContentRect_styleMask_backing_defer(
            NSWindow::alloc(main),
            frame,
            NSWindowStyleMask::Borderless,
            NSBackingStoreType::Buffered,
            false,
        );
        window.setReleasedWhenClosed(false);
        window.setContentView(Some(&view));
        view.loadHTMLString_baseURL(&NSString::from_str(html), None);
        (window, view)
    };
    JOB.set(Some(Job { window, view, done: Done::new(sender) }));
    true
}

fn wait_and_start(
    app: &AppHandle,
    paper: Paper,
    start: impl FnOnce(&Job, &NSPrintInfo) + Send + 'static,
    done: &Receiver<bool>,
) -> Result<bool, String> {
    let deadline = Instant::now() + LOAD_WAIT;
    let loading = |_| JOB.with_borrow(|job| job.as_ref().is_none_or(|job| unsafe { job.view.isLoading() }));
    while on_main(app, loading)? {
        if Instant::now() > deadline {
            return Err("The print document did not load".into());
        }
        std::thread::sleep(LOAD_POLL);
    }
    on_main(app, move |_| {
        JOB.with_borrow(|job| {
            if let Some(job) = job {
                start(job, &print_info(paper));
            }
        });
    })?;
    done.recv().map_err(|_| "The print job went away".into())
}

fn print_info(paper: Paper) -> Retained<NSPrintInfo> {
    let info = NSPrintInfo::new();
    let points = |mm: f64| mm * POINTS_PER_MM;
    let wide = paper.width > paper.height;
    info.setOrientation(if wide { NSPaperOrientation::Landscape } else { NSPaperOrientation::Portrait });
    info.setPaperSize(NSSize::new(points(paper.width), points(paper.height)));
    info.setTopMargin(points(paper.margins.top));
    info.setRightMargin(points(paper.margins.right));
    info.setBottomMargin(points(paper.margins.bottom));
    info.setLeftMargin(points(paper.margins.left));
    info.setHorizontallyCentered(false);
    info.setVerticallyCentered(false);
    info
}

fn start(job: &Job, info: &NSPrintInfo, window: &NSWindow, panels: bool) {
    // SAFETY: plain calls on the main thread; `Done` lives in `JOB` until the operation has told it how it ended, and
    // has the method named here.
    unsafe {
        let operation = job.view.printOperationWithPrintInfo(info);
        operation.setShowsPrintPanel(panels);
        operation.setShowsProgressPanel(panels);
        // The web view lays the pages out in another process and answers on the main thread, which must stay free.
        operation.setCanSpawnSeparateThread(true);
        operation.setJobTitle(job.view.title().as_deref());
        if let Some(view) = operation.view() {
            view.setFrame(NSRect::new(NSPoint::ZERO, info.paperSize()));
        }
        operation.runOperationModalForWindow_delegate_didRunSelector_contextInfo(
            window,
            Some(&job.done),
            Some(sel!(printOperationDidRun:success:contextInfo:)),
            std::ptr::null_mut(),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_real_paper_is_used() {
        let margins = Margins { top: 18.0, right: 12.0, bottom: 18.0, left: 12.0 };
        let letter = Paper { width: 279.4, height: 215.9, margins };
        assert_eq!(letter.sound(), letter);
        let a4 = Paper { width: 210.0, height: 297.0, margins: Margins::default() };
        for (width, height) in [(0.0, 297.0), (f64::NAN, 297.0), (210.0, 1e9), (-1.0, 5.0), (20.0, 297.0)] {
            assert_eq!(Paper { width, height, margins }.sound(), a4);
        }
    }
}
