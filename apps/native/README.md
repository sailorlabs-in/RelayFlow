# RelayFlow Native Client (`@chat-app/native`)

Pure-Rust native client workspace targeting Windows, Linux, macOS, Android, and iOS using **Slint** (no WebView) and a UI-agnostic **`relayflow-core`** crate.

## Workspace Layout

- `crates/relayflow-core` — Platform-independent client core:
  - `crypto.rs`: RSA-OAEP (SHA-256) password encryption via `GET /api/crypto/public-key`
  - `session.rs`: Shared `CookieStoreMutex` (`rf_at` / `rf_rt`) with persistent `cookies.json` storage
  - `client.rs`: REST client with single-flight `401` -> `/api/auth/refresh` retry for Auth, Users/Friends, DMs/Messages, and Groups/Channels
  - `realtime.rs`: Socket.IO v4 client for `/chat` (`join.conversation`, `send.message`, `edit.message`, `delete.message`, `toggle.reaction`, `messages.read`, `typing.*`, `user.status.update`)
  - `cache.rs`: Local SQLite (`rusqlite`) cache for DMs, groups, and paginated message history
- `crates/relayflow-app` — Native Slint UI (`relayflow` desktop binary). Screens are ports of chat-web components; theme and icons are generated from chat-web by `tools/native/gen-theme.mjs` and `tools/native/gen-icons.mjs`.

See [AGENTS.md](AGENTS.md) for the porting guide, gotchas, status and roadmap.

## Common Commands (from repo root)

```bash
npx nx run @chat-app/native:serve
npx nx run @chat-app/native:typecheck
npx nx run @chat-app/native:lint
npx nx run @chat-app/native:test
npx nx run @chat-app/native:build
```

Default Gateway URL can be overridden with `RELAYFLOW_API_URL` (defaults to `http://localhost:4001`) or changed directly in the login header.
