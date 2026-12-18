use serde::Deserialize;
use thiserror::Error;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ValidationFieldError {
    pub field: String,
    pub message: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GatewayErrorEnvelope {
    pub success: bool,
    pub status_code: u16,
    pub error_code: String,
    pub message: String,
    #[serde(default)]
    pub errors: Option<Vec<ValidationFieldError>>,
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub timestamp: Option<String>,
    #[serde(default)]
    pub correlation_id: Option<String>,
}

#[derive(Debug, Error)]
pub enum CoreError {
    #[error("network error: {0}")]
    Network(#[from] reqwest::Error),

    #[error("invalid URL: {0}")]
    InvalidUrl(#[from] url::ParseError),

    #[error("invalid JSON response: {0}")]
    Json(#[from] serde_json::Error),

    #[error("SQLite cache error: {0}")]
    Cache(#[from] rusqlite::Error),

    #[error("RSA encryption error: {0}")]
    Crypto(String),

    #[error("realtime socket error: {0}")]
    Realtime(String),

    #[error("gateway error ({status_code} {error_code}): {message}")]
    Gateway {
        status_code: u16,
        error_code: String,
        message: String,
        errors: Option<Vec<ValidationFieldError>>,
        correlation_id: Option<String>,
    },

    #[error("unexpected HTTP status {status_code}: {body}")]
    HttpStatus { status_code: u16, body: String },

    #[error("session expired or not authenticated")]
    Unauthenticated,
}

impl From<GatewayErrorEnvelope> for CoreError {
    fn from(err: GatewayErrorEnvelope) -> Self {
        Self::Gateway {
            status_code: err.status_code,
            error_code: err.error_code,
            message: err.message,
            errors: err.errors,
            correlation_id: err.correlation_id,
        }
    }
}

impl CoreError {
    /// The gateway's user-facing message (`error.response.data.message`).
    pub fn gateway_message(&self) -> Option<&str> {
        match self {
            Self::Gateway { message, .. } if !message.is_empty() => Some(message),
            _ => None,
        }
    }

    /// The gateway's error code (`error.response.data.errorCode`).
    pub fn error_code(&self) -> Option<&str> {
        match self {
            Self::Gateway { error_code, .. } => Some(error_code),
            _ => None,
        }
    }

    /// True when no HTTP response arrived (axios: `!error.response`).
    pub fn is_network(&self) -> bool {
        matches!(self, Self::Network(_))
    }
}
