//! Auth flow, the native counterpart of the auth thunks and reducers in
//! apps/chat-web/src/store/slices/authSlice.ts. Network calls run on the tokio
//! runtime; results are applied to the `AuthState` global on the UI thread.

use std::future::Future;
use std::sync::Arc;
use std::time::Duration;

use relayflow_core::{CoreError, RelayFlowClient, SelfUser};
use slint::{ComponentHandle, SharedString, Weak};
use tokio::runtime::Runtime;

use crate::prefs::Prefs;
use crate::{toast, AppWindow, AuthState, Theme};

/// Shared handles the callbacks need.
#[derive(Clone)]
pub struct AuthContext {
    pub client: RelayFlowClient,
    pub runtime: Arc<Runtime>,
    pub ui: Weak<AppWindow>,
}

impl AuthContext {
    /// Runs `fut` on the runtime and hands its result to `done` on the UI thread.
    fn run<T, F, D>(&self, fut: F, done: D)
    where
        T: Send + 'static,
        F: Future<Output = Result<T, CoreError>> + Send + 'static,
        D: FnOnce(&AppWindow, Result<T, CoreError>) + Send + 'static,
    {
        let ui = self.ui.clone();
        self.runtime.spawn(async move {
            let result = fut.await;
            let _ = slint::invoke_from_event_loop(move || {
                if let Some(ui) = ui.upgrade() {
                    done(&ui, result);
                }
            });
        });
    }
}

/// `error.response?.data?.message || (!error.response && error.message) || fallback`.
/// `network_text` is false for thunks that skip the middle clause.
fn error_message(err: &CoreError, fallback: &str, network_text: bool) -> String {
    if let Some(msg) = err.gateway_message() {
        return msg.to_string();
    }
    if network_text && err.is_network() {
        // axios reports a request that never got a response as "Network Error".
        return "Network Error".to_string();
    }
    fallback.to_string()
}

fn fail(ui: &AppWindow, message: String) {
    let state = ui.global::<AuthState>();
    state.set_status("failed".into());
    state.set_error(message.into());
    state.set_error_seq(state.get_error_seq() + 1);
}

fn user_label(user: &SelfUser) -> String {
    user.display_name
        .as_deref()
        .filter(|s| !s.is_empty())
        .or(user.username.as_deref())
        .unwrap_or(&user.email)
        .to_string()
}

/// loginUser / verifyEmailOtp / verify2FaOtp fulfilled with a user: sign in
/// and adopt the user's saved theme, like the reducers do.
pub fn sign_in(ui: &AppWindow, user: &SelfUser) {
    let state = ui.global::<AuthState>();
    state.set_status("succeeded".into());
    state.set_error("".into());
    state.set_is_authenticated(true);
    state.set_requires_verification(false);
    state.set_requires_2fa(false);
    state.set_verification_email("".into());
    state.set_temp_2fa_user_id("".into());
    state.set_user_name(user_label(user).into());

    let mut prefs = Prefs::load();
    prefs.theme_mode = user.theme_mode.clone().unwrap_or_else(|| "system".into());
    prefs.theme_schema = user.theme_schema.clone().unwrap_or_else(|| "arctic_glass".into());
    prefs.time_format = user.time_format.clone().unwrap_or_else(|| "12h".into());
    prefs.save();
    apply_theme(ui, &prefs);
}

pub fn apply_theme(ui: &AppWindow, prefs: &Prefs) {
    let theme = ui.global::<Theme>();
    theme.set_mode(prefs.theme_mode.as_str().into());
    theme.set_schema(prefs.theme_schema.as_str().into());
    ui.global::<crate::Prefs>()
        .set_theme_mode(prefs.theme_mode.as_str().into());
}

pub fn bind(ui: &AppWindow, ctx: AuthContext) {
    let state = ui.global::<AuthState>();

    state.on_is_valid_username(|name| {
        !name.is_empty()
            && name
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    });
    state.on_digits_only(|value| {
        SharedString::from(value.chars().filter(char::is_ascii_digit).collect::<String>())
    });
    state.on_trim(|value| SharedString::from(value.trim()));

    state.on_clear_error({
        let ui = ctx.ui.clone();
        move || {
            if let Some(ui) = ui.upgrade() {
                ui.global::<AuthState>().set_error("".into());
            }
        }
    });

    state.on_cancel_verification({
        let ui = ctx.ui.clone();
        move || {
            if let Some(ui) = ui.upgrade() {
                let s = ui.global::<AuthState>();
                s.set_requires_verification(false);
                s.set_requires_2fa(false);
                s.set_verification_email("".into());
                s.set_temp_2fa_user_id("".into());
                s.set_error("".into());
                s.set_status("idle".into());
                s.set_resend_status("idle".into());
                s.set_resend_error("".into());
            }
        }
    });

    // keepMeSignedIn chosen at login; verify-email / verify-2fa carry it on.
    let keep_me_signed_in = Arc::new(std::sync::atomic::AtomicBool::new(false));

    state.on_login({
        let ctx = ctx.clone();
        let keep = keep_me_signed_in.clone();
        move |email, password, keep_signed_in| {
            let Some(ui) = ctx.ui.upgrade() else { return };
            let s = ui.global::<AuthState>();
            s.set_status("loading".into());
            s.set_error("".into());
            keep.store(keep_signed_in, std::sync::atomic::Ordering::Relaxed);
            let client = ctx.client.clone();
            let email = email.to_string();
            let password = password.to_string();
            ctx.run(
                async move { client.login(&email, &password, keep_signed_in).await },
                |ui, result| match result {
                    Ok(res) => {
                        let s = ui.global::<AuthState>();
                        if res.requires_verification == Some(true) {
                            s.set_status("succeeded".into());
                            s.set_requires_verification(true);
                            s.set_verification_email(res.email.unwrap_or_default().into());
                        } else if res.requires_2fa == Some(true) {
                            s.set_status("succeeded".into());
                            s.set_requires_2fa(true);
                            s.set_temp_2fa_user_id(res.user_id.unwrap_or_default().into());
                            s.set_verification_email(res.email.unwrap_or_default().into());
                        } else if let Some(user) = res.user {
                            sign_in(ui, &user);
                        } else {
                            fail(ui, "Login failed. Invalid email or password.".into());
                        }
                    }
                    Err(err) => fail(
                        ui,
                        error_message(&err, "Login failed. Invalid email or password.", true),
                    ),
                },
            );
        }
    });

    state.on_register({
        let ctx = ctx.clone();
        let keep = keep_me_signed_in.clone();
        move |email, password, username, display_name| {
            let Some(ui) = ctx.ui.upgrade() else { return };
            let s = ui.global::<AuthState>();
            s.set_status("loading".into());
            s.set_error("".into());
            keep.store(false, std::sync::atomic::Ordering::Relaxed);
            let client = ctx.client.clone();
            let (email, password, username, display_name) = (
                email.to_string(),
                password.to_string(),
                username.to_string(),
                display_name.to_string(),
            );
            ctx.run(
                async move {
                    client
                        .register(&email, &password, &username, Some(&display_name))
                        .await
                },
                |ui, result| match result {
                    Ok(user) => {
                        let s = ui.global::<AuthState>();
                        s.set_status("succeeded".into());
                        s.set_error("".into());
                        if !user.email.is_empty() {
                            s.set_requires_verification(true);
                            s.set_verification_email(user.email.as_str().into());
                        }
                        toast::success(ui, "Account created! Code sent.");
                    }
                    Err(err) => fail(
                        ui,
                        error_message(&err, "Registration failed. Please try again.", true),
                    ),
                },
            );
        }
    });

    state.on_verify_email({
        let ctx = ctx.clone();
        let keep = keep_me_signed_in.clone();
        move |otp| {
            let Some(ui) = ctx.ui.upgrade() else { return };
            let s = ui.global::<AuthState>();
            s.set_status("loading".into());
            s.set_error("".into());
            s.set_resend_error("".into());
            let email = s.get_verification_email().to_string();
            let keep_signed_in = keep.load(std::sync::atomic::Ordering::Relaxed);
            let client = ctx.client.clone();
            let otp = otp.to_string();
            ctx.run(
                async move { client.verify_email(&email, &otp, keep_signed_in).await },
                |ui, result| match result {
                    Ok(res) => match res.user {
                        Some(user) => sign_in(ui, &user),
                        None => fail(ui, "Verification failed. Invalid or expired OTP.".into()),
                    },
                    Err(err) => fail(
                        ui,
                        error_message(&err, "Verification failed. Invalid or expired OTP.", false),
                    ),
                },
            );
        }
    });

    state.on_verify_2fa({
        let ctx = ctx.clone();
        let keep = keep_me_signed_in.clone();
        move |otp, remember_device| {
            let Some(ui) = ctx.ui.upgrade() else { return };
            let s = ui.global::<AuthState>();
            s.set_status("loading".into());
            s.set_error("".into());
            let user_id = s.get_temp_2fa_user_id().to_string();
            let keep_signed_in = keep.load(std::sync::atomic::Ordering::Relaxed);
            let client = ctx.client.clone();
            let otp = otp.to_string();
            ctx.run(
                async move {
                    client
                        .verify_2fa(&user_id, &otp, remember_device, keep_signed_in)
                        .await
                },
                |ui, result| match result {
                    Ok(res) => match res.user {
                        Some(user) => sign_in(ui, &user),
                        None => fail(ui, "2FA verification failed. Invalid or expired OTP.".into()),
                    },
                    Err(err) => fail(
                        ui,
                        error_message(&err, "2FA verification failed. Invalid or expired OTP.", false),
                    ),
                },
            );
        }
    });

    state.on_resend_verification({
        let ctx = ctx.clone();
        move || {
            let Some(ui) = ctx.ui.upgrade() else { return };
            let s = ui.global::<AuthState>();
            s.set_resend_status("sending".into());
            s.set_resend_error("".into());
            let email = s.get_verification_email().to_string();
            let client = ctx.client.clone();
            ctx.run(
                async move { client.resend_verification(&email).await },
                |ui, result| {
                    let s = ui.global::<AuthState>();
                    match result {
                        Ok(_) => {
                            s.set_resend_status("sent".into());
                            toast::success(ui, "A new verification code has been sent to your email.");
                            let weak = ui.as_weak();
                            slint::Timer::single_shot(Duration::from_secs(5), move || {
                                if let Some(ui) = weak.upgrade() {
                                    ui.global::<AuthState>().set_resend_status("idle".into());
                                }
                            });
                        }
                        Err(err) => {
                            s.set_resend_status("idle".into());
                            s.set_resend_error(
                                error_message(&err, "Failed to resend verification code.", false).into(),
                            );
                        }
                    }
                },
            );
        }
    });

    state.on_forgot_password({
        let ctx = ctx.clone();
        move |email| {
            let Some(ui) = ctx.ui.upgrade() else { return };
            let s = ui.global::<AuthState>();
            s.set_forgot_status("loading".into());
            s.set_forgot_error("".into());
            let client = ctx.client.clone();
            let email = email.to_string();
            ctx.run(
                async move { client.forgot_password(&email).await },
                |ui, result| {
                    let s = ui.global::<AuthState>();
                    match result {
                        Ok(_) => {
                            s.set_forgot_status("success".into());
                            toast::success(ui, "Password reset link sent!");
                        }
                        Err(err) => {
                            s.set_forgot_status("failed".into());
                            s.set_forgot_error(
                                error_message(&err, "Failed to request reset link.", false).into(),
                            );
                        }
                    }
                },
            );
        }
    });

    state.on_reset_password({
        let ctx = ctx.clone();
        move |password| {
            let Some(ui) = ctx.ui.upgrade() else { return };
            let s = ui.global::<AuthState>();
            s.set_reset_status("loading".into());
            let token = s.get_reset_token().to_string();
            let client = ctx.client.clone();
            let password = password.to_string();
            ctx.run(
                async move { client.reset_password(&token, &password).await },
                |ui, result| {
                    let s = ui.global::<AuthState>();
                    match result {
                        Ok(_) => {
                            s.set_reset_status("success".into());
                            toast::success(ui, "Password updated successfully!");
                            let weak = ui.as_weak();
                            slint::Timer::single_shot(Duration::from_secs(3), move || {
                                if let Some(ui) = weak.upgrade() {
                                    ui.global::<AuthState>().invoke_reset_finished();
                                }
                            });
                        }
                        Err(err) => {
                            s.set_reset_status("failed".into());
                            s.set_reset_error(
                                error_message(
                                    &err,
                                    "Reset failed. The token is invalid or has expired.",
                                    true,
                                )
                                .into(),
                            );
                        }
                    }
                },
            );
        }
    });

    state.on_reset_finished({
        let ui = ctx.ui.clone();
        move || {
            if let Some(ui) = ui.upgrade() {
                let s = ui.global::<AuthState>();
                s.set_reset_token("".into());
                s.set_reset_status("idle".into());
                s.set_reset_error("".into());
            }
        }
    });

    state.on_logout({
        let ctx = ctx.clone();
        move || {
            let client = ctx.client.clone();
            ctx.run(async move { client.logout().await }, |ui, _| {
                let s = ui.global::<AuthState>();
                s.set_is_authenticated(false);
                s.set_user_name("".into());
                s.set_status("idle".into());
            });
        }
    });
}

/// Restores a saved session at startup (fetchCurrentUser): a valid session
/// cookie skips the sign-in screen.
pub fn restore_session(ctx: &AuthContext) {
    let client = ctx.client.clone();
    ctx.run(async move { client.get_me().await }, |ui, result| {
        if let Ok(user) = result {
            sign_in(ui, &user);
        }
        ui.global::<AuthState>().set_restoring(false);
    });
}
