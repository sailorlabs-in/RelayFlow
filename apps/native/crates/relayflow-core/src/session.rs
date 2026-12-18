use std::fs::File;
use std::io::{BufReader, BufWriter};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use reqwest_cookie_store::{CookieStore, CookieStoreMutex};
use url::Url;

use crate::cache::app_data_dir;

/// Shared cookie jar backed by `reqwest_cookie_store`, allowing both `reqwest`
/// HTTP requests and `rust_socketio` WebSocket/polling handshakes to share
/// the signed `rf_at` and `rf_rt` httpOnly cookies.
#[derive(Clone)]
pub struct SessionCookieJar {
    inner: Arc<CookieStoreMutex>,
    persist_path: Option<PathBuf>,
}

impl SessionCookieJar {
    pub fn open_default() -> Self {
        let path = app_data_dir().map(|dir| {
            let _ = std::fs::create_dir_all(&dir);
            dir.join("cookies.json")
        });
        Self::open(path)
    }

    pub fn open_ephemeral() -> Self {
        Self::open(None)
    }

    pub fn open(persist_path: Option<PathBuf>) -> Self {
        let store = persist_path
            .as_deref()
            .and_then(load_cookie_store)
            .unwrap_or_default();

        Self {
            inner: Arc::new(CookieStoreMutex::new(store)),
            persist_path,
        }
    }

    pub fn provider(&self) -> Arc<CookieStoreMutex> {
        Arc::clone(&self.inner)
    }

    /// Formats the `Cookie` header value matching `base_url` (e.g. `rf_at=...`).
    pub fn cookie_header_for(&self, base_url: &str) -> Option<String> {
        let url = Url::parse(base_url).ok()?;
        let store = self.inner.lock().ok()?;
        let pairs: Vec<String> = store
            .get_request_values(&url)
            .map(|(name, value)| format!("{name}={value}"))
            .collect();
        if pairs.is_empty() {
            None
        } else {
            Some(pairs.join("; "))
        }
    }

    pub fn save(&self) {
        let Some(path) = &self.persist_path else {
            return;
        };
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let Ok(store) = self.inner.lock() else {
            return;
        };
        if let Ok(file) = File::create(path) {
            let mut writer = BufWriter::new(file);
            let _ = cookie_store::serde::json::save(&store, &mut writer);
        }
    }

    pub fn clear(&self) {
        if let Ok(mut store) = self.inner.lock() {
            store.clear();
        }
        if let Some(path) = &self.persist_path {
            let _ = std::fs::remove_file(path);
        }
    }
}

fn load_cookie_store(path: &Path) -> Option<CookieStore> {
    let file = File::open(path).ok()?;
    let reader = BufReader::new(file);
    cookie_store::serde::json::load(reader).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cookie_header_formats_stored_cookie() {
        let jar = SessionCookieJar::open_ephemeral();
        let url = Url::parse("http://localhost:4001/api/auth/login").expect("url");
        {
            let provider = jar.provider();
            let mut store = provider.lock().expect("lock");
            store
                .parse("rf_at=s%3Atoken.sig; Path=/; HttpOnly", &url)
                .expect("parse cookie");
        }
        let header = jar
            .cookie_header_for("http://localhost:4001/chat")
            .expect("header");
        assert!(header.contains("rf_at=s%3Atoken.sig"));
    }
}
