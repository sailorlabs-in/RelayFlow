use std::sync::Arc;

use reqwest::header::{HeaderMap, HeaderValue};
use reqwest::{Method, Response, StatusCode};
use serde::de::DeserializeOwned;
use serde::Serialize;
use tokio::sync::Mutex;
use uuid::Uuid;

use crate::crypto::encrypt_password;
use crate::error::{CoreError, GatewayErrorEnvelope};
use crate::models::{
    AuthResult, Conversation, CreateChannelRequest, CreateConversationRequest, CreateGroupRequest,
    DmConversation, FriendRequestsResponse, Friendship, GroupWithDetails, HealthResponse,
    LoginRequest, Message, PublicKeyResponse, PublicUser, RegisterRequest, ResponseEnvelope,
    SelfUser, SendFriendRequestBody, SuccessFlag, UpdateProfileRequest, Verify2FaRequest,
    VerifyEmailRequest,
};
use crate::session::SessionCookieJar;

#[derive(Clone)]
pub struct RelayFlowClient {
    base_url: String,
    device_id: String,
    cookies: SessionCookieJar,
    http: reqwest::Client,
    refresh_lock: Arc<Mutex<()>>,
}

impl RelayFlowClient {
    pub fn new(base_url: impl Into<String>) -> Result<Self, CoreError> {
        let device_id = format!("native-{}", Uuid::new_v4());
        Self::with_storage(base_url, device_id, SessionCookieJar::open_default())
    }

    pub fn new_ephemeral(base_url: impl Into<String>) -> Result<Self, CoreError> {
        let device_id = format!("native-{}", Uuid::new_v4());
        Self::with_storage(base_url, device_id, SessionCookieJar::open_ephemeral())
    }

    pub fn with_storage(
        base_url: impl Into<String>,
        device_id: impl Into<String>,
        cookies: SessionCookieJar,
    ) -> Result<Self, CoreError> {
        let base_url = base_url.into().trim_end_matches('/').to_string();
        let device_id = device_id.into();

        let mut default_headers = HeaderMap::new();
        if let Ok(val) = HeaderValue::from_str(&device_id) {
            default_headers.insert("x-device-id", val);
        }

        let http = reqwest::Client::builder()
            .cookie_provider(cookies.provider())
            .user_agent(concat!("RelayFlowNative/", env!("CARGO_PKG_VERSION")))
            .default_headers(default_headers)
            .build()?;

        Ok(Self {
            base_url,
            device_id,
            cookies,
            http,
            refresh_lock: Arc::new(Mutex::new(())),
        })
    }

    pub fn base_url(&self) -> &str {
        &self.base_url
    }

    pub fn device_id(&self) -> &str {
        &self.device_id
    }

    pub fn cookie_header(&self) -> Option<String> {
        self.cookies.cookie_header_for(&self.base_url)
    }

    fn endpoint(&self, path: &str) -> String {
        let normalized = path.trim_start_matches('/');
        format!("{}/api/{normalized}", self.base_url)
    }

    // ---- Health & Crypto ----

    pub async fn health(&self) -> Result<HealthResponse, CoreError> {
        self.request_json::<(), HealthResponse>(Method::GET, "health", None, false)
            .await
    }

    pub async fn fetch_public_key(&self) -> Result<PublicKeyResponse, CoreError> {
        self.request_json::<(), PublicKeyResponse>(
            Method::GET,
            "crypto/public-key",
            None,
            false,
        )
        .await
    }

    // ---- Auth ----

    pub async fn register(
        &self,
        email: &str,
        password: &str,
        username: &str,
        display_name: Option<&str>,
    ) -> Result<SelfUser, CoreError> {
        let key = self.fetch_public_key().await?;
        let encrypted = encrypt_password(&key.public_key, password)?;

        let payload = RegisterRequest {
            email: email.trim().to_string(),
            password: encrypted,
            username: username.trim().to_string(),
            display_name: display_name
                .map(str::trim)
                .filter(|v| !v.is_empty())
                .map(ToString::to_string),
        };

        self.request_json(Method::POST, "auth/register", Some(&payload), false)
            .await
    }

    pub async fn login(
        &self,
        email: &str,
        password: &str,
        keep_me_signed_in: bool,
    ) -> Result<AuthResult, CoreError> {
        let key = self.fetch_public_key().await?;
        let encrypted = encrypt_password(&key.public_key, password)?;

        let payload = LoginRequest {
            email: email.trim().to_string(),
            password: encrypted,
            device_id: Some(self.device_id.clone()),
            keep_me_signed_in,
        };

        let result: AuthResult = self
            .request_json(Method::POST, "auth/login", Some(&payload), false)
            .await?;
        if result.user.is_some() {
            self.cookies.save();
        }
        Ok(result)
    }

    pub async fn verify_email(
        &self,
        email: &str,
        otp: &str,
        keep_me_signed_in: bool,
    ) -> Result<AuthResult, CoreError> {
        let payload = VerifyEmailRequest {
            email: email.trim().to_string(),
            otp: otp.trim().to_string(),
            device_id: Some(self.device_id.clone()),
            keep_me_signed_in,
        };

        let result: AuthResult = self
            .request_json(Method::POST, "auth/verify-email", Some(&payload), false)
            .await?;
        if result.user.is_some() {
            self.cookies.save();
        }
        Ok(result)
    }

    pub async fn verify_2fa(
        &self,
        user_id: &str,
        otp: &str,
        remember_device: bool,
        keep_me_signed_in: bool,
    ) -> Result<AuthResult, CoreError> {
        let payload = Verify2FaRequest {
            user_id: user_id.trim().to_string(),
            otp: otp.trim().to_string(),
            device_id: Some(self.device_id.clone()),
            remember_device: Some(remember_device),
            keep_me_signed_in,
        };

        let result: AuthResult = self
            .request_json(Method::POST, "auth/verify-2fa", Some(&payload), false)
            .await?;
        if result.user.is_some() {
            self.cookies.save();
        }
        Ok(result)
    }

    /// POST /api/auth/resend-verification
    pub async fn resend_verification(&self, email: &str) -> Result<serde_json::Value, CoreError> {
        let body = serde_json::json!({ "email": email.trim() });
        self.request_json(Method::POST, "auth/resend-verification", Some(&body), false)
            .await
    }

    /// POST /api/auth/forgot-password
    pub async fn forgot_password(&self, email: &str) -> Result<serde_json::Value, CoreError> {
        let body = serde_json::json!({ "email": email.trim() });
        self.request_json(Method::POST, "auth/forgot-password", Some(&body), false)
            .await
    }

    /// POST /api/auth/reset-password. The new password is RSA-encrypted like
    /// login and register.
    pub async fn reset_password(&self, token: &str, password: &str) -> Result<serde_json::Value, CoreError> {
        let key = self.fetch_public_key().await?;
        let encrypted = encrypt_password(&key.public_key, password)?;
        let body = serde_json::json!({ "token": token, "password": encrypted });
        self.request_json(Method::POST, "auth/reset-password", Some(&body), false)
            .await
    }

    pub async fn refresh(&self) -> Result<SuccessFlag, CoreError> {
        let _guard = self.refresh_lock.lock().await;
        let response = self
            .send_raw::<()>(Method::POST, "auth/refresh", None)
            .await?;
        let res: SuccessFlag = decode_envelope(response).await?;
        self.cookies.save();
        Ok(res)
    }

    pub async fn logout(&self) -> Result<SuccessFlag, CoreError> {
        let res = self
            .request_json::<(), SuccessFlag>(Method::POST, "auth/logout", None, false)
            .await;
        self.cookies.clear();
        res
    }

    // ---- Users & Friends ----

    pub async fn get_me(&self) -> Result<SelfUser, CoreError> {
        self.request_json::<(), SelfUser>(Method::GET, "users/me", None, true)
            .await
    }

    pub async fn update_status(&self, status: &str) -> Result<SelfUser, CoreError> {
        let payload = UpdateProfileRequest {
            display_name: None,
            status: Some(status.to_string()),
            theme_mode: None,
            theme_schema: None,
        };
        self.request_json(Method::PATCH, "users/profile", Some(&payload), true)
            .await
    }

    pub async fn update_theme(
        &self,
        theme_schema: &str,
        theme_mode: &str,
    ) -> Result<SelfUser, CoreError> {
        let payload = UpdateProfileRequest {
            display_name: None,
            status: None,
            theme_mode: Some(theme_mode.to_string()),
            theme_schema: Some(theme_schema.to_string()),
        };
        self.request_json(Method::PATCH, "users/profile", Some(&payload), true)
            .await
    }

    pub async fn list_friends(&self) -> Result<Vec<PublicUser>, CoreError> {
        self.request_json::<(), Vec<PublicUser>>(Method::GET, "users/friends", None, true)
            .await
    }

    pub async fn list_friend_requests(&self) -> Result<FriendRequestsResponse, CoreError> {
        self.request_json::<(), FriendRequestsResponse>(
            Method::GET,
            "users/friends/requests",
            None,
            true,
        )
        .await
    }

    pub async fn search_friends(&self, query: &str) -> Result<Vec<PublicUser>, CoreError> {
        let url = reqwest::Url::parse_with_params(
            &self.endpoint("users/search-friend"),
            &[("query", query)],
        )?;
        self.request_url::<(), Vec<PublicUser>>(Method::GET, url, None, true)
            .await
    }

    pub async fn send_friend_request(
        &self,
        email_or_username: &str,
    ) -> Result<Friendship, CoreError> {
        let payload = SendFriendRequestBody {
            email_or_username: email_or_username.trim().to_string(),
        };
        self.request_json(Method::POST, "users/friends/request", Some(&payload), true)
            .await
    }

    pub async fn accept_friend_request(&self, request_id: &str) -> Result<Friendship, CoreError> {
        self.request_json::<(), Friendship>(
            Method::POST,
            &format!("users/friends/requests/{request_id}/accept"),
            None,
            true,
        )
        .await
    }

    pub async fn decline_friend_request(&self, request_id: &str) -> Result<SuccessFlag, CoreError> {
        self.request_json::<(), SuccessFlag>(
            Method::POST,
            &format!("users/friends/requests/{request_id}/decline"),
            None,
            true,
        )
        .await
    }

    pub async fn remove_friend(&self, friend_id: &str) -> Result<SuccessFlag, CoreError> {
        self.request_json::<(), SuccessFlag>(
            Method::DELETE,
            &format!("users/friends/{friend_id}"),
            None,
            true,
        )
        .await
    }

    // ---- Chat & DMs ----

    pub async fn list_dm_conversations(&self) -> Result<Vec<DmConversation>, CoreError> {
        self.request_json::<(), Vec<DmConversation>>(
            Method::GET,
            "chat/conversations",
            None,
            true,
        )
        .await
    }

    pub async fn create_or_open_dm(&self, peer_user_id: &str) -> Result<Conversation, CoreError> {
        let payload = CreateConversationRequest {
            user_ids: vec![peer_user_id.to_string()],
        };
        self.request_json(Method::POST, "chat/conversations", Some(&payload), true)
            .await
    }

    pub async fn get_messages(
        &self,
        conversation_id: &str,
        limit: usize,
        offset: usize,
    ) -> Result<Vec<Message>, CoreError> {
        let limit_str = limit.to_string();
        let offset_str = offset.to_string();
        let url = reqwest::Url::parse_with_params(
            &self.endpoint(&format!("chat/conversations/{conversation_id}/messages")),
            &[("limit", limit_str.as_str()), ("offset", offset_str.as_str())],
        )?;
        let mut messages: Vec<Message> =
            self.request_url::<(), Vec<Message>>(Method::GET, url, None, true).await?;
        // Gateway returns DESC; reverse so oldest-to-newest chronological order is ready for UI.
        messages.reverse();
        Ok(messages)
    }

    pub async fn delete_conversation(&self, conversation_id: &str) -> Result<SuccessFlag, CoreError> {
        self.request_json::<(), SuccessFlag>(
            Method::DELETE,
            &format!("chat/conversations/{conversation_id}"),
            None,
            true,
        )
        .await
    }

    // ---- Groups & Channels ----

    pub async fn list_groups(&self) -> Result<Vec<GroupWithDetails>, CoreError> {
        self.request_json::<(), Vec<GroupWithDetails>>(Method::GET, "groups", None, true)
            .await
    }

    pub async fn create_group(
        &self,
        name: &str,
        description: Option<&str>,
        member_user_ids: Option<Vec<String>>,
    ) -> Result<GroupWithDetails, CoreError> {
        let payload = CreateGroupRequest {
            name: name.trim().to_string(),
            description: description
                .map(str::trim)
                .filter(|v| !v.is_empty())
                .map(ToString::to_string),
            member_user_ids,
        };
        self.request_json(Method::POST, "groups", Some(&payload), true)
            .await
    }

    pub async fn create_channel(
        &self,
        group_id: &str,
        name: &str,
        layout: Option<&str>,
        section_id: Option<&str>,
    ) -> Result<Conversation, CoreError> {
        let payload = CreateChannelRequest {
            name: name.trim().to_string(),
            layout: layout.map(ToString::to_string),
            section_id: section_id.map(ToString::to_string),
        };
        self.request_json(
            Method::POST,
            &format!("groups/{group_id}/channels"),
            Some(&payload),
            true,
        )
        .await
    }

    pub async fn accept_group_invite(&self, token: &str) -> Result<GroupWithDetails, CoreError> {
        self.request_json::<(), GroupWithDetails>(
            Method::POST,
            &format!("groups/invite/accept/{}", token.trim()),
            None,
            true,
        )
        .await
    }

    // ---- Internal HTTP helpers ----

    async fn request_json<B, T>(
        &self,
        method: Method,
        path: &str,
        body: Option<&B>,
        allow_refresh: bool,
    ) -> Result<T, CoreError>
    where
        B: Serialize + ?Sized,
        T: DeserializeOwned,
    {
        let url = reqwest::Url::parse(&self.endpoint(path))?;
        self.request_url(method, url, body, allow_refresh).await
    }

    async fn request_url<B, T>(
        &self,
        method: Method,
        url: reqwest::Url,
        body: Option<&B>,
        allow_refresh: bool,
    ) -> Result<T, CoreError>
    where
        B: Serialize + ?Sized,
        T: DeserializeOwned,
    {
        let response = self.send_url(method.clone(), url.clone(), body).await?;

        if response.status() == StatusCode::UNAUTHORIZED && allow_refresh {
            self.refresh().await.map_err(|_| CoreError::Unauthenticated)?;
            let retried = self.send_url(method, url, body).await?;
            return decode_envelope(retried).await;
        }

        decode_envelope(response).await
    }

    async fn send_raw<B>(
        &self,
        method: Method,
        path: &str,
        body: Option<&B>,
    ) -> Result<Response, CoreError>
    where
        B: Serialize + ?Sized,
    {
        let url = reqwest::Url::parse(&self.endpoint(path))?;
        self.send_url(method, url, body).await
    }

    async fn send_url<B>(
        &self,
        method: Method,
        url: reqwest::Url,
        body: Option<&B>,
    ) -> Result<Response, CoreError>
    where
        B: Serialize + ?Sized,
    {
        let mut req = self.http.request(method, url);
        if let Some(payload) = body {
            req = req.json(payload);
        }
        Ok(req.send().await?)
    }
}

async fn decode_envelope<T: DeserializeOwned>(response: Response) -> Result<T, CoreError> {
    let status = response.status();
    let bytes = response.bytes().await?;

    if status.is_success() {
        let envelope: ResponseEnvelope<T> = serde_json::from_slice(&bytes)?;
        return Ok(envelope.data);
    }

    if let Ok(err_env) = serde_json::from_slice::<GatewayErrorEnvelope>(&bytes) {
        return Err(err_env.into());
    }

    let body = String::from_utf8_lossy(&bytes).into_owned();
    Err(CoreError::HttpStatus {
        status_code: status.as_u16(),
        body,
    })
}
