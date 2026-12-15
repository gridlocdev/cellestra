//! The system's dialogs. A headless run shows none: it notes each one and gives it the answer a check has ready, or
//! cancels it.

use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

use crate::files::saved_format;
use crate::{Desktop, lock};

/// What a check answers the next dialogs with.
#[derive(Clone, Debug, PartialEq)]
pub enum Answer {
    File(PathBuf),
    /// The button that does what the question is about.
    Yes,
}

/// None when a person is there to ask.
fn unasked(app: &AppHandle, shown: String) -> Option<Option<Answer>> {
    let desktop = app.state::<Desktop>();
    if !desktop.headless {
        return None;
    }
    let mut log = lock(&desktop.log);
    log.dialogs.push(shown);
    Some(if log.answers.is_empty() { None } else { Some(log.answers.remove(0)) })
}

fn chosen(answer: Option<Answer>) -> Option<PathBuf> {
    match answer? {
        Answer::File(path) => Some(path),
        Answer::Yes => None,
    }
}

/// A question with two buttons. Return takes the first, so the one to be careful with comes second.
pub struct Question<'a> {
    pub message: &'a str,
    pub detail: &'a str,
    pub first: &'a str,
    pub second: &'a str,
    pub warning: bool,
}

/// True for the first button. `headless` says which one a headless run presses unless a check has an answer.
pub fn ask(window: &WebviewWindow, question: &Question, headless: bool) -> bool {
    if let Some(answer) = unasked(window.app_handle(), question.message.to_string()) {
        return if answer == Some(Answer::Yes) { !headless } else { headless };
    }
    let buttons = MessageDialogButtons::OkCancelCustom(question.first.into(), question.second.into());
    let kind = if question.warning { MessageDialogKind::Warning } else { MessageDialogKind::Info };
    let dialog = window.dialog().message(question.detail).title(question.message);
    dialog.kind(kind).buttons(buttons).parent(window).blocking_show()
}

/// The file to open, or None when the dialog was cancelled.
pub fn pick_to_open(window: &WebviewWindow) -> Option<PathBuf> {
    if let Some(answer) = unasked(window.app_handle(), "Open".into()) {
        return chosen(answer);
    }
    // Excel workbooks open as a new .ods (PRD §8.19).
    let dialog = window
        .dialog()
        .file()
        .set_parent(window)
        .add_filter("Spreadsheets", &["ods", "csv", "tsv", "xlsx", "xlsm"])
        .add_filter("OpenDocument Spreadsheet", &["ods"])
        .add_filter("Excel Workbook", &["xlsx", "xlsm"]);
    dialog.blocking_pick_file()?.into_path().ok()
}

/// Where to save a file called `name`, or None when the dialog was cancelled.
pub fn pick_to_save(window: &WebviewWindow, name: &str) -> Option<PathBuf> {
    if let Some(answer) = unasked(window.app_handle(), format!("Save {name}")) {
        return chosen(answer);
    }
    let dialog = window.dialog().file().set_parent(window).set_file_name(name);
    let dialog = match saved_format(Path::new(name)) {
        Some(format) => dialog.add_filter(format.to_uppercase(), &[format]),
        None if name.to_lowercase().ends_with(".pdf") => dialog.add_filter("PDF", &["pdf"]),
        None => dialog
            .add_filter("Spreadsheets", &["ods", "csv", "tsv"])
            .add_filter("OpenDocument Spreadsheet", &["ods"]),
    };
    dialog.blocking_save_file()?.into_path().ok()
}
