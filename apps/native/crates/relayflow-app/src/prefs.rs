//! Local preferences, the native counterpart of chat-web's localStorage keys
//! (`rf-theme`, `rf-theme-schema`, `rf-time-format`) and its device token.

use std::path::PathBuf;

use relayflow_core::cache::app_data_dir;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Prefs {
    pub theme_mode: String,
    pub theme_schema: String,
    pub time_format: String,
    pub device_id: String,
}

impl Default for Prefs {
    fn default() -> Self {
        // Same defaults as the initial auth state in authSlice.ts.
        Self {
            theme_mode: "system".into(),
            theme_schema: "arctic_glass".into(),
            time_format: "12h".into(),
            device_id: String::new(),
        }
    }
}

fn prefs_path() -> Option<PathBuf> {
    app_data_dir().map(|dir| dir.join("prefs.json"))
}

impl Prefs {
    /// Loads saved preferences, creating a stable device id on first run
    /// (like getOrCreateDeviceToken in chat-web).
    pub fn load() -> Self {
        let mut prefs: Prefs = prefs_path()
            .and_then(|p| std::fs::read(p).ok())
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        if prefs.device_id.is_empty() {
            prefs.device_id = format!("native-{}", uuid::Uuid::new_v4());
            prefs.save();
        }
        prefs
    }

    pub fn save(&self) {
        let Some(path) = prefs_path() else {
            return;
        };
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        if let Ok(json) = serde_json::to_vec_pretty(self) {
            let _ = std::fs::write(path, json);
        }
    }
}
