//! Toasts, the native counterpart of `showToast` in chat-web utils/toast.ts.
//! The UI (components/toaster.slint) animates them in and out and dismisses
//! them after autoClose; Rust adds items and drops them once they have left.

use std::cell::Cell;
use std::rc::Rc;

use slint::{ComponentHandle, Model, ModelRc, SharedString, VecModel};

use crate::{AppWindow, ToastItem, Toasts};

thread_local! {
    static NEXT_ID: Cell<i32> = const { Cell::new(1) };
}

pub fn bind(ui: &AppWindow) {
    let model: Rc<VecModel<ToastItem>> = Rc::new(VecModel::default());
    let toasts = ui.global::<Toasts>();
    toasts.set_items(ModelRc::from(model.clone()));
    toasts.on_remove(move |id| {
        if let Some(index) = model.iter().position(|t| t.id == id) {
            model.remove(index);
        }
    });
    let weak = ui.as_weak();
    toasts.on_dismiss(move |id| {
        if let Some(ui) = weak.upgrade() {
            ui.global::<Toasts>().set_leaving_id(id);
        }
    });
}

fn push(ui: &AppWindow, kind: &str, message: &str) {
    let items = ui.global::<Toasts>().get_items();
    let Some(model) = items.as_any().downcast_ref::<VecModel<ToastItem>>() else {
        return;
    };
    let id = NEXT_ID.with(|n| {
        let id = n.get();
        n.set(id + 1);
        id
    });
    // react-toastify defaults to newestOnTop: false, so new toasts go last.
    model.push(ToastItem {
        id,
        kind: SharedString::from(kind),
        message: SharedString::from(message),
    });
}

pub fn success(ui: &AppWindow, message: &str) {
    push(ui, "success", message);
}

pub fn info(ui: &AppWindow, message: &str) {
    push(ui, "info", message);
}

pub fn warning(ui: &AppWindow, message: &str) {
    push(ui, "warning", message);
}

/// Like showToast.error: messages about expired sessions or tokens are dropped.
pub fn error(ui: &AppWindow, message: &str) {
    let lower = message.to_lowercase();
    if ["expired", "unauthorized", "token", "session"]
        .iter()
        .any(|w| lower.contains(w))
    {
        return;
    }
    push(ui, "error", message);
}
