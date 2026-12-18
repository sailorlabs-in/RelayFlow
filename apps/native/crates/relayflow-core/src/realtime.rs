use futures_util::FutureExt;
use rust_socketio::asynchronous::{Client, ClientBuilder};
use rust_socketio::{Event, Payload};
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::sync::mpsc;

use crate::error::CoreError;
use crate::models::{Conversation, Friendship, GroupWithDetails, Message, PresenceEntry};

#[derive(Debug, Clone)]
pub enum RealtimeEvent {
    Connected,
    Disconnected,
    AuthRequired,
    Error(String),
    MessageNew(Message),
    MessageUpdated(Message),
    MessageDeleted {
        message_id: String,
        conversation_id: String,
    },
    MessagesRead {
        conversation_id: String,
        read_by: String,
        read_by_name: String,
    },
    ConversationDeleted {
        conversation_id: String,
    },
    TypingStarted {
        conversation_id: String,
        user_id: String,
    },
    TypingStopped {
        conversation_id: String,
        user_id: String,
    },
    UserStatusChanged {
        user_id: String,
        status: String,
        auto_status: String,
    },
    PresenceFullSync(Vec<PresenceEntry>),
    FriendRequestReceived(Friendship),
    FriendRequestAccepted(Friendship),
    FriendRequestDeclined {
        id: String,
    },
    FriendRemoved {
        friend_id: String,
    },
    GroupCreated(GroupWithDetails),
    GroupUpdated(GroupWithDetails),
    GroupDeleted {
        group_id: String,
    },
    GroupChannelCreated {
        group_id: String,
        channel: Conversation,
    },
    GroupChannelDeleted {
        group_id: String,
        channel_id: String,
    },
}

#[derive(Clone)]
pub struct RealtimeClient {
    socket: Client,
}

impl RealtimeClient {
    pub async fn connect(
        base_url: &str,
        cookie_header: &str,
    ) -> Result<(Self, mpsc::UnboundedReceiver<RealtimeEvent>), CoreError> {
        let (tx, rx) = mpsc::unbounded_channel();

        let tx_open = tx.clone();
        let tx_close = tx.clone();
        let tx_err = tx.clone();
        let tx_any = tx;

        let base = base_url.trim_end_matches('/');
        let socket = ClientBuilder::new(base)
            .namespace("/chat")
            .opening_header("Cookie", cookie_header)
            .reconnect(false)
            .on("open", move |_, _| {
                let tx = tx_open.clone();
                async move {
                    let _ = tx.send(RealtimeEvent::Connected);
                }
                .boxed()
            })
            .on("close", move |_, _| {
                let tx = tx_close.clone();
                async move {
                    let _ = tx.send(RealtimeEvent::Disconnected);
                }
                .boxed()
            })
            .on("error", move |payload, _| {
                let tx = tx_err.clone();
                async move {
                    let msg = extract_text_or_message(&payload);
                    if msg.to_lowercase().contains("unauthorized") {
                        let _ = tx.send(RealtimeEvent::AuthRequired);
                    } else {
                        let _ = tx.send(RealtimeEvent::Error(msg));
                    }
                }
                .boxed()
            })
            .on_any(move |event, payload, _| {
                let tx = tx_any.clone();
                async move {
                    if let Event::Custom(name) = event {
                        if let Some(parsed) = parse_custom_event(&name, payload) {
                            let _ = tx.send(parsed);
                        }
                    }
                }
                .boxed()
            })
            .connect()
            .await
            .map_err(|err| CoreError::Realtime(err.to_string()))?;

        Ok((Self { socket }, rx))
    }

    pub async fn join_conversation(&self, conversation_id: &str) -> Result<(), CoreError> {
        self.emit("join.conversation", json!({ "conversationId": conversation_id }))
            .await
    }

    pub async fn leave_conversation(&self, conversation_id: &str) -> Result<(), CoreError> {
        self.emit("leave.conversation", json!({ "conversationId": conversation_id }))
            .await
    }

    pub async fn send_message(
        &self,
        conversation_id: &str,
        content: &str,
        parent_id: Option<&str>,
        is_markdown: bool,
    ) -> Result<(), CoreError> {
        let mut body = json!({
            "conversationId": conversation_id,
            "content": content,
            "isMarkdown": is_markdown,
        });
        if let Some(pid) = parent_id.filter(|v| !v.is_empty()) {
            body["parentId"] = Value::String(pid.to_string());
        }
        self.emit("send.message", body).await
    }

    pub async fn edit_message(
        &self,
        message_id: &str,
        conversation_id: &str,
        content: &str,
    ) -> Result<(), CoreError> {
        self.emit(
            "edit.message",
            json!({
                "messageId": message_id,
                "conversationId": conversation_id,
                "content": content,
            }),
        )
        .await
    }

    pub async fn delete_message(
        &self,
        message_id: &str,
        conversation_id: &str,
    ) -> Result<(), CoreError> {
        self.emit(
            "delete.message",
            json!({
                "messageId": message_id,
                "conversationId": conversation_id,
            }),
        )
        .await
    }

    pub async fn toggle_reaction(
        &self,
        message_id: &str,
        conversation_id: &str,
        emoji: &str,
    ) -> Result<(), CoreError> {
        self.emit(
            "toggle.reaction",
            json!({
                "messageId": message_id,
                "conversationId": conversation_id,
                "emoji": emoji,
            }),
        )
        .await
    }

    pub async fn mark_messages_read(&self, conversation_id: &str) -> Result<(), CoreError> {
        self.emit("messages.read", json!({ "conversationId": conversation_id }))
            .await
    }

    pub async fn typing_started(&self, conversation_id: &str) -> Result<(), CoreError> {
        self.emit("typing.started", json!({ "conversationId": conversation_id }))
            .await
    }

    pub async fn typing_stopped(&self, conversation_id: &str) -> Result<(), CoreError> {
        self.emit("typing.stopped", json!({ "conversationId": conversation_id }))
            .await
    }

    pub async fn update_status(&self, status: &str, auto_status: &str) -> Result<(), CoreError> {
        self.emit(
            "user.status.update",
            json!({ "status": status, "autoStatus": auto_status }),
        )
        .await
    }

    pub async fn disconnect(&self) -> Result<(), CoreError> {
        self.socket
            .disconnect()
            .await
            .map_err(|err| CoreError::Realtime(err.to_string()))
    }

    async fn emit(&self, event: &str, payload: Value) -> Result<(), CoreError> {
        self.socket
            .emit(event, payload)
            .await
            .map_err(|err| CoreError::Realtime(err.to_string()))
    }
}

fn extract_first_value(payload: Payload) -> Option<Value> {
    match payload {
        Payload::Text(mut values) => values.drain(..).next(),
        #[allow(deprecated)]
        Payload::String(s) => serde_json::from_str(&s).ok(),
        Payload::Binary(_) => None,
    }
}

fn extract_text_or_message(payload: &Payload) -> String {
    match payload {
        Payload::Text(values) => values
            .first()
            .and_then(|v| {
                v.get("message")
                    .and_then(Value::as_str)
                    .map(ToString::to_string)
                    .or_else(|| v.as_str().map(ToString::to_string))
                    .or_else(|| Some(v.to_string()))
            })
            .unwrap_or_else(|| "socket error".to_string()),
        #[allow(deprecated)]
        Payload::String(s) => s.clone(),
        Payload::Binary(_) => "binary socket error".to_string(),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct MessageDeletedPayload {
    message_id: String,
    conversation_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct MessagesReadPayload {
    conversation_id: String,
    read_by: String,
    #[serde(default)]
    read_by_name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ConversationDeletedPayload {
    conversation_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TypingPayload {
    conversation_id: String,
    user_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UserStatusChangedPayload {
    user_id: String,
    status: String,
    #[serde(default)]
    auto_status: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PresenceFullSyncPayload {
    #[serde(default)]
    users: Vec<PresenceEntry>,
}

#[derive(Deserialize)]
struct IdPayload {
    id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FriendRemovedPayload {
    friend_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GroupDeletedPayload {
    group_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GroupChannelCreatedPayload {
    group_id: String,
    channel: Conversation,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GroupChannelDeletedPayload {
    group_id: String,
    channel_id: String,
}

fn parse_custom_event(name: &str, payload: Payload) -> Option<RealtimeEvent> {
    let val = extract_first_value(payload)?;
    match name {
        "message.new" => serde_json::from_value::<Message>(val)
            .ok()
            .map(RealtimeEvent::MessageNew),
        "message.updated" => serde_json::from_value::<Message>(val)
            .ok()
            .map(RealtimeEvent::MessageUpdated),
        "message.deleted" => serde_json::from_value::<MessageDeletedPayload>(val)
            .ok()
            .map(|p| RealtimeEvent::MessageDeleted {
                message_id: p.message_id,
                conversation_id: p.conversation_id,
            }),
        "messages.read" => serde_json::from_value::<MessagesReadPayload>(val)
            .ok()
            .map(|p| RealtimeEvent::MessagesRead {
                conversation_id: p.conversation_id,
                read_by: p.read_by,
                read_by_name: p.read_by_name,
            }),
        "conversation.deleted" => serde_json::from_value::<ConversationDeletedPayload>(val)
            .ok()
            .map(|p| RealtimeEvent::ConversationDeleted {
                conversation_id: p.conversation_id,
            }),
        "typing.started" => serde_json::from_value::<TypingPayload>(val)
            .ok()
            .map(|p| RealtimeEvent::TypingStarted {
                conversation_id: p.conversation_id,
                user_id: p.user_id,
            }),
        "typing.stopped" => serde_json::from_value::<TypingPayload>(val)
            .ok()
            .map(|p| RealtimeEvent::TypingStopped {
                conversation_id: p.conversation_id,
                user_id: p.user_id,
            }),
        "user.status.changed" => serde_json::from_value::<UserStatusChangedPayload>(val)
            .ok()
            .map(|p| RealtimeEvent::UserStatusChanged {
                user_id: p.user_id,
                status: p.status,
                auto_status: p.auto_status,
            }),
        "user.presence.full.sync" => serde_json::from_value::<PresenceFullSyncPayload>(val)
            .ok()
            .map(|p| RealtimeEvent::PresenceFullSync(p.users)),
        "friend.request.received" => serde_json::from_value::<Friendship>(val)
            .ok()
            .map(RealtimeEvent::FriendRequestReceived),
        "friend.request.accepted" => serde_json::from_value::<Friendship>(val)
            .ok()
            .map(RealtimeEvent::FriendRequestAccepted),
        "friend.request.declined" => serde_json::from_value::<IdPayload>(val)
            .ok()
            .map(|p| RealtimeEvent::FriendRequestDeclined { id: p.id }),
        "friend.removed" => serde_json::from_value::<FriendRemovedPayload>(val)
            .ok()
            .map(|p| RealtimeEvent::FriendRemoved {
                friend_id: p.friend_id,
            }),
        "group.created" => serde_json::from_value::<GroupWithDetails>(val)
            .ok()
            .map(RealtimeEvent::GroupCreated),
        "group.updated" => serde_json::from_value::<GroupWithDetails>(val)
            .ok()
            .map(RealtimeEvent::GroupUpdated),
        "group.deleted" => serde_json::from_value::<GroupDeletedPayload>(val)
            .ok()
            .map(|p| RealtimeEvent::GroupDeleted {
                group_id: p.group_id,
            }),
        "group.channel.created" => serde_json::from_value::<GroupChannelCreatedPayload>(val)
            .ok()
            .map(|p| RealtimeEvent::GroupChannelCreated {
                group_id: p.group_id,
                channel: p.channel,
            }),
        "group.channel.deleted" => serde_json::from_value::<GroupChannelDeletedPayload>(val)
            .ok()
            .map(|p| RealtimeEvent::GroupChannelDeleted {
                group_id: p.group_id,
                channel_id: p.channel_id,
            }),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_message_new_payload() {
        let payload = Payload::Text(vec![json!({
            "id": "msg-1",
            "conversationId": "conv-1",
            "senderId": "user-1",
            "content": "hello from rust",
            "isRead": false,
            "isMarkdown": false,
            "isEdited": false,
            "createdAt": "2026-12-18T12:00:00Z"
        })]);

        let ev = parse_custom_event("message.new", payload).expect("parsed");
        match ev {
            RealtimeEvent::MessageNew(msg) => {
                assert_eq!(msg.id, "msg-1");
                assert_eq!(msg.conversation_id, "conv-1");
                assert_eq!(msg.content, "hello from rust");
            }
            other => panic!("unexpected variant: {other:?}"),
        }
    }
}
