# RelayFlow (Real-Time Communication Platform)

RelayFlow is a modern, high-performance real-time messaging platform built using a NestJS and Next.js monorepo architecture. The platform demonstrates production-grade system design, asynchronous event processing, presence tracking, and scalable backend services.

---

## Architecture Overview

RelayFlow is designed as an **Nx Monorepo** structured around three primary applications and modular shared libraries.

```mermaid
graph TD
    Client[Next.js Client: chat-web] <-->|HTTP & WebSockets| GW[NestJS Gateway Service]
    GW -->|SQL Queries| DB[(PostgreSQL Database)]
    GW <-->|Pub/Sub & Cache| Redis[(Redis Broker)]
    GW -->|Queue Jobs| BullMQ[BullMQ Job Queue]

    subgraph Background Processing
        BullMQ -->|Asynchronous Worker| Worker[NestJS Worker Service]
        Worker -->|Nodemailer SMTP| Zoho[Zoho SMTP Server]
        Worker -->|Push Notifications| Vibe[vibe-message SDK]
    end
```

---

## Application Structure

All apps reside in the `apps/` folder:

### 1. `apps/chat-web` (Next.js Frontend Client)

- **Stack**: Next.js, React, TailwindCSS, Redux Toolkit, Socket.IO Client.
- **Purpose**: Responsive chat interface for end users.
- **Core Flows**:
  - Real-time text messaging, typing indicators, read receipts, and friends list dashboards.
  - Registering Service Workers with the `vibe-message` push notification client in the user's browser for foreground/background alerts.
- **Layout** (`src/`): `app/` holds only routes; feature code lives in `features/<domain>/` (`auth`, `dashboard`, `chat`, `groups`, `friends`, `voice`, `mobile`, `admin`, `profile`, `notifications`), each with `components/`, `hooks/`, `utils/` as needed. Shared UI is in `components/`, state in `store/`, helpers in `utils/`, styles in `styles/`. See `AGENTS.md` for the full map.

### 2. `apps/gateway` (NestJS Monolith API & WebSocket Server)

- **Stack**: NestJS, TypeORM, Socket.IO.
- **Purpose**: Entrypoint API and WebSockets server.
- **Layout** (`src/app/`): each domain module only exposes services; every HTTP controller lives in `rest/`, so the module graph has no cycles.

```
src/
├── main.ts
└── app/
    ├── app.module.ts
    ├── auth/             # AuthService, cookie + refresh-session services, guards/, decorators/
    ├── crypto/           # CryptoService (RSA-OAEP password decryption)
    ├── users/            # UsersService (profiles, friends, search)
    ├── chat/             # ChatService, NotificationService
    ├── groups/           # GroupsService (groups, roles, sections, invites)
    ├── email/            # EmailService (pushes jobs to the emails queue)
    ├── realtime/         # gateways/realtime.gateway.ts, processors/, guards/rate-limit.guard.ts
    ├── queue-dashboard/  # BullMQ queues + Bull Board at /api/admin/queues
    ├── health/           # /health controller
    └── rest/             # RestModule: controllers/ (auth, users, chat, groups, admin) and dtos/
```

### 3. `apps/worker-service` (NestJS Asynchronous Background Processor)

- **Stack**: NestJS, BullMQ, Nodemailer, EJS Templates, vibe-message.
- **Purpose**: Background execution handler for offloading non-blocking workflows.
- **Layout** (`src/app/`), one feature module per queue:
  - `notification/processors/notification.processor.ts`: delivers web push notifications using the server-side `vibe-message` SDK.
  - `email/processors/email.processor.ts`: renders EJS templates (`src/assets/templates`) and sends SMTP transactional emails.
  - `system-cleanup/`: scheduled cleanup jobs (`processors/`, `services/`, `utils/bucket-storage.util.ts`).

### 4. `libs/` (shared libraries)

Each lib is an npm workspace package imported as `@chat-app/<name>`:

```
libs/
├── common/            # @chat-app/common: global exception filter, response interceptor, request-id middleware
├── config/            # @chat-app/config: ConfigModule, env schema and namespaced configs
├── logger/            # @chat-app/logger: pino logger module
├── shared-constants/  # @chat-app/shared-constants: enums, verbiage, chat constants (also used by chat-web)
├── modules/
│   ├── queues/        # @chat-app/queues: queue names and default job options
│   └── redis/         # @chat-app/redis: global RedisModule / RedisService
└── persistence/
    └── database/      # @chat-app/database: TypeORM module, entities, migrations
```

### Authentication

- **Cookie sessions.** The gateway issues two signed httpOnly cookies:
  - `rf_at`: the short-lived access token (15 minutes).
  - `rf_rt`: the refresh token, sent only to `/api/auth`.

  Both are `HttpOnly`, `Priority=High`, with configurable `Secure`, `SameSite` and `Domain`.

  The browser sends them automatically, both to REST endpoints and to the Socket.IO handshake. No token is kept in `localStorage`.

- **Keep me signed in.** With the box checked on the login form, the session lasts 7 days and the cookies survive a browser restart. Unchecked, it is a short-term session: 12 hours, and the cookies are cleared when the browser closes.
- **Refresh rotation.** `POST /api/auth/refresh` issues a new refresh token each time it is called, without extending the session past its original expiry. An old token still works for 10 seconds; after that, reusing it revokes the session. `POST /api/auth/logout` ends the session on the server.
- **Encrypted passwords.** On login and sign-up the client encrypts the password with the gateway's RSA public key (`GET /api/crypto/public-key`, RSA-OAEP SHA-256), and the gateway decrypts it with the private key.
- **Configuration.** All of these keys are documented in `.env.example`:
  - `JWT_REFRESH_SECRET`
  - `JWT_ACCESS_EXPIRATION`, `JWT_REFRESH_EXPIRATION` and `JWT_REFRESH_EXPIRATION_SHORT_TERM`
  - `COOKIE_SECRET` and `COOKIE_SECURE` (set `COOKIE_SECURE=true` behind HTTPS)
  - `COOKIE_SAME_SITE` and `COOKIE_DOMAIN`
  - `CORS_ORIGINS`
  - `RSA_PRIVATE_KEY` and `RSA_PUBLIC_KEY` (required in production)
  - `SWAGGER_USERNAME` and `SWAGGER_PASSWORD`

### API responses

Successful calls return `{ "success": true, "data": ..., "timestamp": ... }`. Every error has the same shape:

```json
{
  "success": false,
  "statusCode": 401,
  "errorCode": "auth.invalid-credentials",
  "message": "Invalid email/username or password",
  "path": "/api/auth/login",
  "timestamp": "2026-12-16T04:52:06.500Z",
  "correlationId": "ce6a521c-9a84-421f-b92b-90028c421cc2"
}
```

- `errorCode` is a stable code from the `ErrorCodes` catalog in `@chat-app/shared-constants`. Its format is `<domain>.<reason>`, for example `group.not-a-member` or `common.too-many-requests`.
- Validation failures also include `errors: [{ field, message }]`.
- `correlationId` matches the `x-request-id` response header and the server log entry for that request.

---

## Database & Broker Ownership

### PostgreSQL

Stores structural system data and persistence models:

- **Users & Sessions**: Identifiers, security details (hashes, active OTP states), and notification preferences.
- **Conversations & Members**: Relationships linking users to direct messages (DMs) or group channels.
- **Messages**: Chat logs, media metadata, and delivery states.

### Redis

Used as a real-time data broker and cache:

- **Presence tracking**: Current status (`online`, `offline`, `away`, `dnd`) and `lastSeen` metadata.
- **Typing state caching**: Micro-state triggers.
- **Socket mapping**: Mappings of connected user socket IDs to distribute incoming real-time messages.
- **BullMQ storage**: Stores job data and state transitions for the queue management system.

---

## Workflow & Communication Flows

### 1. Asynchronous User Registration / Verification Workflow

1. User registers via `POST /auth/register` on the **Gateway**.
2. **Gateway** saves the unverified user with a 6-digit OTP code to **PostgreSQL**.
3. **Gateway** dispatches a `send-verification-email` job to the `emails` BullMQ queue.
4. **Gateway** instantly returns a `201 Created` HTTP response to the client (yielding an extremely fast user experience).
5. In the background, **Worker Service** picks up the job from the queue, renders the `verification.ejs` template, and sends the email via SMTP.

### 2. Real-Time Chat Delivery Workflow

1. User sends a message over Socket.IO (`send.message`) to **Gateway**.
2. **Gateway** records the message to **PostgreSQL**.
3. **Gateway** emits `message.new` to all active socket connections in the conversation room.
4. For users who are offline or away, the **Gateway** adds a `send-push` job to the `notifications` BullMQ queue.
5. In the background, **Worker Service** processes the job and calls the `vibe-message` API to push an alert to the user's client devices.

---

## Quick Reference Scripts

Run these from the root directory:

- **Serving Apps (Development)**:
  ```bash
  npm run serve-all
  ```
- **Serving Apps (Production)**:
  ```bash
  npm run serve-all:prod
  ```
- **Building All Apps**:
  ```bash
  npm run build-all
  ```
- **Linting All Projects**:

  ```bash
  npm run lint:all
  ```

  - **Serving single App (Development)**:

  ```bash
  npx nx serve {app-name}
  ```
