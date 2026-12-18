//! Smoke tests against a running gateway (RELAYFLOW_API_URL, default
//! http://localhost:4001). Ignored by default:
//! `cargo test -p relayflow-core --test live_auth -- --ignored`

use relayflow_core::RelayFlowClient;

fn client() -> RelayFlowClient {
    let url = std::env::var("RELAYFLOW_API_URL").unwrap_or_else(|_| "http://localhost:4001".into());
    RelayFlowClient::new_ephemeral(url).expect("client")
}

#[tokio::test]
#[ignore]
async fn wrong_password_returns_the_gateway_message() {
    let err = client()
        .login("nobody-native-smoke@example.invalid", "wrong-password", false)
        .await
        .expect_err("login must fail");
    assert!(err.gateway_message().is_some(), "got {err:?}");
    assert!(err.error_code().is_some_and(|c| c.starts_with("auth.")), "got {err:?}");
}

#[tokio::test]
#[ignore]
async fn forgot_password_accepts_unknown_emails() {
    client()
        .forgot_password("nobody-native-smoke@example.invalid")
        .await
        .expect("forgot-password must not reveal whether an email exists");
}

#[tokio::test]
#[ignore]
async fn reset_with_a_bad_token_is_rejected() {
    let err = client()
        .reset_password("not-a-real-token", "new-password-123")
        .await
        .expect_err("reset must fail");
    assert!(err.gateway_message().is_some(), "got {err:?}");
}
