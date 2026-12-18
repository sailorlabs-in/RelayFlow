//! RelayFlow native client. Screens mirror apps/chat-web feature by feature
//! (see the "Native app" section of AGENTS.md); networking, sessions and the
//! socket contract live in relayflow-core.

slint::include_modules!();

pub mod auth;
pub mod chat;
pub mod loaders;
pub mod prefs;
pub mod toast;

use std::sync::Arc;

use relayflow_core::{RelayFlowClient, SessionCookieJar};
use slint::ComponentHandle;

const DEFAULT_API_URL: &str = "http://localhost:4001";

pub fn run_app() -> Result<(), Box<dyn std::error::Error>> {
    let prefs = prefs::Prefs::load();
    let api_url = std::env::var("RELAYFLOW_API_URL").unwrap_or_else(|_| DEFAULT_API_URL.into());
    let client = RelayFlowClient::with_storage(
        api_url,
        prefs.device_id.clone(),
        SessionCookieJar::open_default(),
    )?;
    let runtime = Arc::new(
        tokio::runtime::Builder::new_multi_thread()
            .enable_all()
            .build()?,
    );

    let ui = AppWindow::new()?;
    toast::bind(&ui);
    loaders::bind(&ui);
    auth::apply_theme(&ui, &prefs);
    bind_theme_switcher(&ui);

    let ctx = auth::AuthContext {
        client,
        runtime,
        ui: ui.as_weak(),
    };
    auth::bind(&ui, ctx.clone());

    if let Some(token) = reset_token_from_args() {
        ui.global::<AuthState>().set_reset_token(token.into());
    }
    auth::restore_session(&ctx);

    ui.run()?;
    Ok(())
}

/// setThemeMode: switch light / dark / system and remember it (rf-theme).
fn bind_theme_switcher(ui: &AppWindow) {
    let weak = ui.as_weak();
    ui.global::<Prefs>().on_set_theme_mode(move |mode| {
        let Some(ui) = weak.upgrade() else { return };
        let mut prefs = prefs::Prefs::load();
        prefs.theme_mode = mode.to_string();
        prefs.save();
        auth::apply_theme(&ui, &prefs);
    });
}

/// The web reads `?token=` from the reset link. The native app accepts the
/// same link (or `--reset-token <token>`) as a launch argument.
fn reset_token_from_args() -> Option<String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    for (i, arg) in args.iter().enumerate() {
        if arg == "--reset-token" {
            return args.get(i + 1).cloned();
        }
        if let Some(query) = arg.split_once('?').map(|(_, q)| q) {
            for pair in query.split('&') {
                if let Some(token) = pair.strip_prefix("token=") {
                    return Some(token.to_string());
                }
            }
        }
    }
    None
}
