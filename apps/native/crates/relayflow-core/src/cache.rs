use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use directories::ProjectDirs;
use rusqlite::{params, Connection, OptionalExtension};

use crate::error::CoreError;
use crate::models::{DmConversation, GroupWithDetails, Message};

/// Lightweight local SQLite cache for conversations, groups, and messages.
/// Keeps RAM usage low by storing message history on disk and loading only active slices.
#[derive(Clone)]
pub struct LocalCache {
    conn: Arc<Mutex<Connection>>,
}

impl LocalCache {
    pub fn open_default() -> Result<Self, CoreError> {
        let dir = app_data_dir().unwrap_or_else(|| PathBuf::from("."));
        std::fs::create_dir_all(&dir).ok();
        Self::open(dir.join("relayflow_cache.db"))
    }

    pub fn open(path: impl AsRef<Path>) -> Result<Self, CoreError> {
        let conn = Connection::open(path)?;
        init_schema(&conn)?;
        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
        })
    }

    pub fn open_in_memory() -> Result<Self, CoreError> {
        let conn = Connection::open_in_memory()?;
        init_schema(&conn)?;
        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
        })
    }

    pub fn save_dm_conversations(&self, items: &[DmConversation]) -> Result<(), CoreError> {
        let mut conn = self.conn.lock().expect("cache mutex poisoned");
        let tx = conn.transaction()?;
        tx.execute("DELETE FROM dm_conversations", [])?;
        {
            let mut stmt = tx.prepare(
                "INSERT OR REPLACE INTO dm_conversations (id, updated_at, payload) VALUES (?1, ?2, ?3)",
            )?;
            for item in items {
                let json = serde_json::to_string(item)?;
                let updated = item
                    .last_message
                    .as_ref()
                    .map(|m| m.created_at.as_str())
                    .or(item.conversation.updated_at.as_deref())
                    .unwrap_or("");
                stmt.execute(params![item.conversation.id, updated, json])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn load_dm_conversations(&self) -> Result<Vec<DmConversation>, CoreError> {
        let conn = self.conn.lock().expect("cache mutex poisoned");
        let mut stmt = conn.prepare(
            "SELECT payload FROM dm_conversations ORDER BY updated_at DESC",
        )?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(serde_json::from_str(&row?)?);
        }
        Ok(out)
    }

    pub fn save_groups(&self, items: &[GroupWithDetails]) -> Result<(), CoreError> {
        let mut conn = self.conn.lock().expect("cache mutex poisoned");
        let tx = conn.transaction()?;
        tx.execute("DELETE FROM groups", [])?;
        {
            let mut stmt =
                tx.prepare("INSERT OR REPLACE INTO groups (id, name, payload) VALUES (?1, ?2, ?3)")?;
            for item in items {
                let json = serde_json::to_string(item)?;
                stmt.execute(params![item.id, item.name, json])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn load_groups(&self) -> Result<Vec<GroupWithDetails>, CoreError> {
        let conn = self.conn.lock().expect("cache mutex poisoned");
        let mut stmt = conn.prepare("SELECT payload FROM groups ORDER BY name ASC")?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(serde_json::from_str(&row?)?);
        }
        Ok(out)
    }

    pub fn upsert_messages(&self, items: &[Message]) -> Result<(), CoreError> {
        let mut conn = self.conn.lock().expect("cache mutex poisoned");
        let tx = conn.transaction()?;
        {
            let mut stmt = tx.prepare(
                "INSERT OR REPLACE INTO messages (id, conversation_id, created_at, payload)
                 VALUES (?1, ?2, ?3, ?4)",
            )?;
            for msg in items {
                let json = serde_json::to_string(msg)?;
                stmt.execute(params![msg.id, msg.conversation_id, msg.created_at, json])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn load_messages(
        &self,
        conversation_id: &str,
        limit: usize,
    ) -> Result<Vec<Message>, CoreError> {
        let conn = self.conn.lock().expect("cache mutex poisoned");
        let mut stmt = conn.prepare(
            "SELECT payload FROM (
                SELECT payload, created_at FROM messages
                WHERE conversation_id = ?1
                ORDER BY created_at DESC
                LIMIT ?2
             ) ORDER BY created_at ASC",
        )?;
        let rows = stmt.query_map(params![conversation_id, limit as i64], |row| {
            row.get::<_, String>(0)
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(serde_json::from_str(&row?)?);
        }
        Ok(out)
    }

    pub fn delete_message(&self, message_id: &str) -> Result<(), CoreError> {
        let conn = self.conn.lock().expect("cache mutex poisoned");
        conn.execute("DELETE FROM messages WHERE id = ?1", params![message_id])?;
        Ok(())
    }

    pub fn delete_conversation(&self, conversation_id: &str) -> Result<(), CoreError> {
        let mut conn = self.conn.lock().expect("cache mutex poisoned");
        let tx = conn.transaction()?;
        tx.execute(
            "DELETE FROM messages WHERE conversation_id = ?1",
            params![conversation_id],
        )?;
        tx.execute(
            "DELETE FROM dm_conversations WHERE id = ?1",
            params![conversation_id],
        )?;
        tx.commit()?;
        Ok(())
    }

    pub fn set_meta(&self, key: &str, value: &str) -> Result<(), CoreError> {
        let conn = self.conn.lock().expect("cache mutex poisoned");
        conn.execute(
            "INSERT OR REPLACE INTO meta (key, value) VALUES (?1, ?2)",
            params![key, value],
        )?;
        Ok(())
    }

    pub fn get_meta(&self, key: &str) -> Result<Option<String>, CoreError> {
        let conn = self.conn.lock().expect("cache mutex poisoned");
        conn.query_row(
            "SELECT value FROM meta WHERE key = ?1",
            params![key],
            |row| row.get(0),
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn clear_all(&self) -> Result<(), CoreError> {
        let mut conn = self.conn.lock().expect("cache mutex poisoned");
        let tx = conn.transaction()?;
        tx.execute("DELETE FROM messages", [])?;
        tx.execute("DELETE FROM dm_conversations", [])?;
        tx.execute("DELETE FROM groups", [])?;
        tx.commit()?;
        Ok(())
    }
}

pub fn app_data_dir() -> Option<PathBuf> {
    ProjectDirs::from("com", "RelayFlow", "RelayFlowNative")
        .map(|dirs| dirs.data_local_dir().to_path_buf())
}

fn init_schema(conn: &Connection) -> Result<(), rusqlite::Error> {
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         CREATE TABLE IF NOT EXISTS dm_conversations (
             id TEXT PRIMARY KEY,
             updated_at TEXT NOT NULL,
             payload TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS groups (
             id TEXT PRIMARY KEY,
             name TEXT NOT NULL,
             payload TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS messages (
             id TEXT PRIMARY KEY,
             conversation_id TEXT NOT NULL,
             created_at TEXT NOT NULL,
             payload TEXT NOT NULL
         );
         CREATE INDEX IF NOT EXISTS idx_messages_conv_time
             ON messages (conversation_id, created_at DESC);
         CREATE TABLE IF NOT EXISTS meta (
             key TEXT PRIMARY KEY,
             value TEXT NOT NULL
         );",
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn message_upsert_order_and_delete() {
        let cache = LocalCache::open_in_memory().expect("open memory db");
        let m1 = Message {
            id: "m1".into(),
            conversation_id: "c1".into(),
            sender_id: "u1".into(),
            content: "first".into(),
            is_read: false,
            is_markdown: false,
            is_edited: false,
            edited_at: None,
            media: None,
            parent_id: None,
            parent_message: None,
            reactions: None,
            read_by: None,
            created_at: "2026-01-01T00:00:01Z".into(),
            updated_at: None,
        };
        let m2 = Message {
            id: "m2".into(),
            content: "second".into(),
            created_at: "2026-01-01T00:00:02Z".into(),
            ..m1.clone()
        };

        cache.upsert_messages(&[m2, m1]).expect("upsert");
        let loaded = cache.load_messages("c1", 50).expect("load");
        assert_eq!(loaded.len(), 2);
        assert_eq!(loaded[0].content, "first");
        assert_eq!(loaded[1].content, "second");

        cache.delete_message("m1").expect("delete");
        let after = cache.load_messages("c1", 50).expect("load after");
        assert_eq!(after.len(), 1);
        assert_eq!(after[0].id, "m2");
    }
}
