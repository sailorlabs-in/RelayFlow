# AGENTS.md: RelayFlow

Guide for AI coding agents (Claude Code, Codex, Cursor, Copilot, Gemini and others) working in this repo. Read this before changing code. `README.md` has the product overview; this file covers how the code is put together and the rules for changing it.

## What this is

RelayFlow is a real-time chat platform: direct messages, groups with channels, sections, roles and permissions, friends, presence, reactions, voice and DM calls, and web push. It is an **Nx monorepo** using **npm workspaces**:

| Project                    | Path                  | Stack                                                             | Port                              |
| -------------------------- | --------------------- | ----------------------------------------------------------------- | --------------------------------- |
| `@chat-app/chat-web`       | `apps/chat-web`       | Next.js 16, React 19, Redux Toolkit, Tailwind 4, Socket.IO client | 4000                              |
| `@chat-app/gateway`        | `apps/gateway`        | NestJS 11, TypeORM, Socket.IO, BullMQ producer                    | 4001 (`/api`, Swagger at `/docs`) |
| `@chat-app/worker-service` | `apps/worker-service` | NestJS 11, BullMQ consumers, Nodemailer + EJS, vibe-message       | 4002                              |

Infrastructure: PostgreSQL (data), Redis (presence, socket maps, rate limits, BullMQ).

## Commands

Run from the repo root.

```bash
npm install                 # also links the @chat-app/* workspace packages
npm run serve-all           # dev: every app in watch mode
npx nx serve @chat-app/gateway          # one app
npx nx build @chat-app/gateway          # builds its libs first (^build)
npm run build-all           # every backend project, then chat-web
npm run lint:all            # eslint on all sources
npx nx run-many -t lint     # per-project lint, including package.json dependency checks
npx nx sync                 # fix TS project references after changing lib imports
npm run test:e2e            # e2e suites (gateway + worker) on a fresh relayflow-test DB, coverage + 85% thresholds
npm run test:e2e:fast -- apps/gateway/test/auth   # one folder, no coverage
```

`.env` lives at the repo root (copy `.env.example`). Every key is validated in `libs/config/src/lib/config.schema.ts`. Add new keys there **and** to `.env.example`.

## Repository layout

```
apps/
  chat-web/src/            app/ (routes only), features/<domain>/, components/ (shared UI), store/, utils/, styles/
  gateway/src/
    main.ts                bootstrap: /api prefix, ValidationPipe, ResponseInterceptor, GlobalExceptionFilter, Swagger
    app/
      app.module.ts
      auth/                services/ (auth, auth-cookie, auth-session), guards/, decorators/, constants/, types/
      crypto/              CryptoService (RSA-OAEP decryption of passwords sent by clients), utils/password-hash.util.ts (Argon2id)
      common/utils/        cors.util.ts (allowed origins for HTTP and Socket.IO)
      users/               services/users.service.ts, utils/user-serializer.util.ts (public and self views of a user)
      chat/                services/chat.service.ts, services/notification.service.ts
      groups/              services/groups.service.ts
      email/               services/email.service.ts (enqueues to the emails queue)
      realtime/            gateways/realtime.gateway.ts, services/conversation-access.service.ts, processors/, guards/rate-limit.guard.ts
      queue-dashboard/     queue registration + Bull Board at /api/admin/queues
      health/              GET /api/health
      rest/                RestModule: controllers/ (auth, crypto, users, chat, groups, admin) and dtos/
  worker-service/src/
    main.ts
    assets/templates/      EJS email templates
    app/
      email/               processors/email.processor.ts
      notification/        processors/notification.processor.ts, utils/push-options.util.ts
      system-cleanup/      processors/, services/, utils/bucket-storage.util.ts (cron jobs)
libs/                      each one is an npm workspace package named @chat-app/<name>
  common/                  GlobalExceptionFilter, CustomException, ResponseInterceptor, RequestIdMiddleware
  config/                  ConfigModule (global), zod env schema, namespaced configs
  logger/                  pino LoggerModule
  shared-constants/        enums, verbiage, chat constants, ErrorCodes catalog; shared with chat-web
  modules/queues/          QueueNames, DEFAULT_QUEUE_JOB_OPTIONS
  modules/redis/           global RedisModule / RedisService
  persistence/database/    DatabaseModule, entities/, migrations/
postman/                   Postman collection and local environment for the REST API
```

## Backend architecture rules

**Module layering in the gateway (keep it acyclic).**

- Domain modules (`auth`, `users`, `chat`, `groups`, `email`) hold **services only**. They export services and never declare controllers.
- Every HTTP controller lives in `app/rest/controllers/` and is registered in `RestModule`. Request and response DTOs go in `app/rest/dtos/{request,response}/`.
- `realtime` depends on domain modules. Domain modules must never import `RealtimeModule` or `RealtimeGateway`. If a controller needs to broadcast after a write, it calls the service and then `realtimeGateway`, as the existing controllers do.
- Dependency direction: `users` ← `auth`/`chat`; `email` ← `auth`/`groups`; `realtime` → `auth`, `chat`, `users`, `groups`; `rest` → everything. **Do not add `forwardRef()`.** If you think you need one, move the code to the right layer.

**Feature folder shape** (both apps): `<feature>/<feature>.module.ts` plus `services/`, `guards/`, `decorators/`, `processors/`, `gateways/`, `utils/`, `types/`, `constants/` as needed. Use kebab-case file names with a role suffix (`*.service.ts`, `*.guard.ts`, `*.processor.ts`, `*.dto.ts`).

**Shared libs.** Import libs only by package name (`@chat-app/database`), never by a relative `libs/...` path. A new lib needs `package.json` (with `main` pointing at `dist`), `project.json` with a `type:*` tag, `tsconfig.json` and `tsconfig.lib.json`, and an entry in the root `tsconfig.json` references. Then run `npm install` and `npx nx sync`. Module-boundary tags are enforced in `eslint.config.mjs`: apps → infra/common/shared/contract; infra → common/contract.

**Dependency injection and types.** These projects use `emitDecoratorMetadata`. Do **not** turn constructor-injected classes into `import type`, because Nest would lose the DI token at runtime. Use `import type` only for pure types.

## Data and migrations

- Entities live in `libs/persistence/database/src/lib/entities/` and must be exported from the lib's `index.ts`. Naming is snake_case through `SnakeNamingStrategy`.
- `migrationsRun: true`: migrations run automatically when the gateway or worker boots. Add a new file in `migrations/` named `<timestamp>-<PascalCaseName>.ts`. Never edit a migration that has already shipped.
- `DB_SYNCHRONIZE` must stay `false` outside throwaway local databases.
- Register repositories with `TypeOrmModule.forFeature([...])` in the module whose providers inject them.

## Auth and authorization

- **Sessions are cookies, not bearer tokens.** Login, `verify-email` and `verify-2fa` set two signed httpOnly cookies with `Priority=High`. `Secure` comes from `COOKIE_SECURE`, `SameSite` from `COOKIE_SAME_SITE` (default `lax`; `none` requires Secure and is checked at boot), and `Domain` from the optional `COOKIE_DOMAIN`:
  - `rf_at`: the short-lived access JWT (`JWT_ACCESS_EXPIRATION`, 15m), path `/`. It never outlives the session.
  - `rf_rt`: the refresh JWT, path `/api/auth`. Its lifetime is the session length.
- **Keep me signed in.** The three sign-in endpoints accept `keepMeSignedIn`, which the refresh token carries forward.
  - When it is true, the session lasts `JWT_REFRESH_EXPIRATION` (7d) and both cookies get a matching `Max-Age` and `Expires`.
  - Otherwise the session is short-term (`JWT_REFRESH_EXPIRATION_SHORT_TERM`, 12h) and the cookies have no expiry, so they end when the browser closes.
  - Refreshing never extends a session: the rotated refresh token keeps the expiry from login.
    Tokens never appear in response bodies, and an `Authorization` header is ignored. `AuthCookieService` sets, reads and clears these cookies. Their names live in `auth/constants/auth.constants.ts`.
- `JwtAuthGuard` (`app/auth/guards`) reads `rf_at`. Get the caller with `@CurrentUser()`.
- `POST /api/auth/refresh` rotates the refresh token. `AuthSessionService` stores the current token id per device in Redis (`auth:refresh:<userId>:<deviceId>`) and rotates it with a Lua script:
  - the previous token is still accepted for 10 seconds, which covers parallel tabs;
  - after that, using an old token revokes the whole device session.
    `POST /api/auth/logout` revokes the session, removes the device, disconnects its sockets and clears the cookies.
- chat-web sends `withCredentials` on every request. In `utils/ApiRequest.ts`, a 401 triggers a single shared refresh and then retries the request once. If the refresh fails, the client dispatches `sessionEnded`. Never store tokens in `localStorage`. Only the `chat_user` profile cache lives there.
- CORS uses an explicit allow-list (`CORS_ORIGINS`, falling back to `FRONTEND_URL`) with credentials, through `app/common/utils/cors.util.ts`. Use it for any new gateway.
- **Passwords are RSA-encrypted in transit.** This covers login and register.
  - The client fetches `GET /api/crypto/public-key`, encrypts with RSA-OAEP SHA-256 (`chat-web/src/utils/passwordEncryption.ts`) and sends base64.
  - `CryptoService.decryptPassword` decrypts it on the server. Login answers an undecryptable password with the same 401 as a wrong one.
  - Keys come from `RSA_PRIVATE_KEY` / `RSA_PUBLIC_KEY` (or the `*_PATH` variants). Production refuses to boot without them, while development generates a temporary pair.
  - `POST /api/crypto/encrypt` exists for testing in Swagger and returns 404 in production.
- Group-scoped permissions: `@UseGuards(JwtAuthGuard, RolesGuard)` plus `@Permissions(GroupPermission.X)`. The permission values are in `group-role.entity.ts` (`manage_group`, `manage_channels`, `manage_roles`, `kick_members`, `send_messages`, `attach_files`, `invite_members`, `delete_other_messages`).
- Platform admin endpoints (`/api/admin/*`) use `JwtAuthGuard` with `PlatformAdminGuard`.
- **Conversation access.** Anything that reads or acts on a conversation by id (REST or socket) goes through `ConversationAccessService.assertCanAccess`: a DM is open only to its members, a group channel to whoever `GroupsService.canUserAccessChannel` allows. Deleting a group channel through the chat API also needs `manage_channels`.
- **User data.** Never return or emit a raw `User` entity. Use `toPublicUser` for anyone else (also strips `loggedInDevices`) and `toSelfUser` for the owner (`users/utils/user-serializer.util.ts`); friendships go through `toPublicFriendship`. As a backstop, `ResponseInterceptor` strips `passwordHash`, `resetPasswordToken`, `resetPasswordExpiresAt` and `rememberedDevices` from every HTTP response, but socket payloads have no backstop.
- WebSocket clients authenticate with the same `rf_at` cookie. A namespace middleware in `RealtimeGateway.afterInit` checks it and rejects the handshake with `unauthorized`. Spam-prone socket handlers use `RateLimitGuard`, which is backed by Redis.
- Swagger (`/docs`) uses basic auth with `SWAGGER_USERNAME` / `SWAGGER_PASSWORD`, falling back to `ADMIN_*`. Bull Board (`/api/admin/queues`; its Nest middleware gets the global prefix) accepts basic auth (`BULL_BOARD_*`, then `ADMIN_*`) or a session cookie belonging to a platform admin.

## Real-time contract

Socket event names are a contract with `chat-web`. If you rename or reshape one, update both sides in the same change.

- Client → server (`@SubscribeMessage`): `join.conversation`, `leave.conversation`, `send.message`, `edit.message`, `delete.message`, `toggle.reaction`, `messages.read`, `typing.started` / `typing.stopped`, `user.status.update`, `voice.*`, `dm.call.*`.
- Server → client: `message.new|updated|deleted`, `group.*`, `friend.*`, `user.*` presence and profile events, `voice.*`, `dm.call.*`, `platform.update-note.published`.
- Presence (`online`/`away`/`dnd`/`offline`) and socket-to-user maps live in Redis. The `realtime-tasks` queue runs a stale-presence sweep.

## Background jobs

Queues (`@chat-app/queues`): `emails`, `notifications`, `system-cleanup`, `realtime-tasks`.

- The gateway only **produces** jobs, except `realtime-tasks`, which it consumes itself. Long or external work (SMTP, push, cleanup) belongs in `worker-service`.
- To add a job: add or reuse a queue name in `libs/modules/queues`, enqueue from a gateway service, and handle `job.name` in the matching worker processor.
- **Push (vibe-message 1.2).** Producers queue `send-push` with `title`, `body`, `recipients`, `metadata` and optional `silent`. `buildPushOptions` in the worker turns the metadata into the tag, action buttons, TTL, urgency and collapse key, so add new push kinds there. Never send with an empty recipient list: the SDK treats a push without targets as a broadcast to every device. The idempotency key stays the same across job retries.
- **Careful:** `system-cleanup` runs repeatable cron jobs **as soon as a worker starts**. These include unverified-account deletion and DM-retention message deletion with bucket media purge. Starting the worker against a database you care about **deletes data** once the jobs are due.

## Frontend notes (chat-web)

```
src/
  app/                 Next.js routes only: page.tsx, layout.tsx, error and not-found pages
  features/<domain>/   components/, hooks/, utils/, types.ts
    landing/           the public page at `/`: components/ (one per section), scenes/ (demos), parts/, hooks/, copy.ts, landing.css
    auth/              AuthGate and the login, sign-up, 2FA and reset forms; AuthPage (/login and /signup)
    dashboard/         ChatApp (loads the dashboard on the client), ChatDashboard (desktop shell), UpdateNoteModal
    chat/              ChatArea, ChatSidebar, message rows, reactions, input
    groups/            GroupRail, channels, sections, roles, members, invites
    friends/           FriendsDashboard (desktop and mobile layouts), FriendsParts, AddFriendView, FriendSidePanel; data and actions in hooks/useFriendsDirectory
    voice/             VoiceDashboard, CallOverlay, participant cards
    mobile/            MobileDashboard, nav bar, tab bar, action sheet, mobile tabs, useMobileBackHandler
    admin/             admin page tabs and modals
    profile/           profile page tabs, retention settings
    notifications/     useNotificationClient, PushPauseControl, utils/pushClient (vibe-message push)
  components/          UI shared by several features (Avatar, Icons, PresenceDot, ConfirmationModal, ThemeSwitcher, AnimatedEmoji, PWARegister, ThemeColorSync)
    motion/            gsap.ts (GSAP and ScrollTrigger setup, useMotion), MotionDirector (modal/sheet entrances)
  store/               Redux store, slices/, socketManager.ts
  utils/               API client, toast, theme, media, permissions, dates
  constants/           config, verbiage and themeSchemas.ts (the built-in colour themes)
  styles/global.css
```

- Keep route files in `app/` thin. Put screen logic in `features/`. A component used by only one feature lives in that feature, and it moves to `components/` once a second feature needs it.
- Imports: use `./x` inside the same folder and `@/...` (maps to `src/`) for everything else. Do not write `../../` chains.
- **What `/` shows** (`utils/homeView.ts`). The server renders the landing page for everyone, except when the URL has `token` or `notificationConvoId`, which only the app can handle. `HOME_VIEW_SCRIPT` runs in `<head>` and hides the landing page before first paint when there is a saved `chat_user` or the app is installed; `HomeGate` then mounts the chat app instead. An ended session shows sign-in, not the landing page. Keep the inline script and `readHomeView` in step, and send signed-out people from other pages to `signedOutRoute()`.
- **Landing page** (`features/landing`). It must not import the store, sockets, the dashboard or the emoji picker, so check the downloaded chunks when you add an import. Its markup is always the finished scene: `useScene` rewinds and plays it once, so it reads the same without JavaScript or with reduced motion. An element GSAP moves must not also have a CSS `transform` or `opacity` transition; use `scale` or `translate` for press feedback. `landing.css` keeps component styles in `@layer components` so Tailwind utilities win, and uses its own text colours (`--lp-ink`, `--lp-on-accent`, a stronger `--text-muted`) to reach 4.5:1 in every theme and mode. Copy must match what the app does; do not claim end-to-end encryption.
- State lives in Redux Toolkit slices under `src/store/slices`. Socket events are wired in `store/socketManager.ts`. UI copy lives in `src/constants/verbiage.ts` and `@chat-app/shared-constants`.
- The app resolves `@chat-app/shared-constants` from source through `tsconfig.json` paths and the `next.config.js` webpack alias. Keep both in sync if the lib moves.
- **Toasts.** Show them with `showToast` (`utils/toast.ts`). Their look and motion live in `components/AppToast.tsx` (icon, close button, transition, `AppToastContainer`) and the "Toasts" section of `global.css`, tinted per type through `--rf-toast-tone`. In-app push notifications use `showNotificationToast` (`features/notifications/components/NotificationToast.tsx`): the same toast card, toned by kind (DM, group, mention, friend request).
- **Push client.** Get the client from `getNotificationClient` and register devices with `registerPushDevice` (`features/notifications/utils/pushClient.ts`). Register the service worker only with `PUSH_SW_URL`: any other URL on the same scope replaces the worker and drops its gateway settings. `public/push-sw.js` is the vibe-message 1.2 worker plus the PWA cache and our click routing, so do not regenerate it with `npx vibe-message init --force`; after an SDK upgrade, merge the new template by hand. SDK widgets (soft-ask prompt, iOS install guide) get the app theme from the `vm-` section of `global.css`.
- **Service worker cache** (end of `public/push-sw.js`). Pages are network first and the cached `/` is only the offline copy; URLs with a query are never stored, because they can carry tokens. Bump `CACHE_NAME` when these rules change.
- **Message rows** (`MessageBubbleRow`, `MessageCompactRow`) are `React.memo`. Pass them event handlers through `useStableHandlers` and render-time helpers as `useCallback`s, or every composer keystroke re-renders the whole feed again.
- **API cache.** Read-heavy GETs go through `cachedGet` (`utils/ApiRequest.ts`): 60s TTL, shared in-flight requests, failures never cached. A successful mutation drops cached reads of its API domain (`/auth` clears all), socket events invalidate what they change (`invalidateForSocketEvent` in `utils/apiCache.ts`), and reconnects and session end clear everything. Do not cache the RSA public key, messages, search or admin data. When you add a socket event that changes cached data, add it to the invalidation map.
- **Motion.** Import GSAP only from `@/components/motion/gsap`. Use `useMotion` (useGSAP that does nothing under `prefers-reduced-motion`) with a scope ref. Use `clearProps` so transforms do not linger: a transformed ancestor breaks `position: fixed` children. Elements with Tailwind `transition-*` classes need `transition: none` while GSAP animates them. Modals, sheets and popovers marked `animate-slide-up` are animated by `MotionDirector`, so do not animate them again. `MotionDirector` also plays their exit: when one unmounts, an inert copy is animated out (set `data-motion-exited` on a surface that animated itself out). For a whole screen, use `useGhostExit` from `@/components/motion/ghost`. Keep entrances short (about 0.25s, transform and opacity only), never animate `filter`, and never animate anything that sits behind glass continuously, because every blurred surface above it would repaint each frame. Decorative glows are static radial gradients, not blurred blobs. The one exception is the sign-in screen (`auth-ambient` in global.css): its glows drift slowly by transform and opacity, and the auth card has no backdrop blur so nothing re-blurs. A whole screen that slides (push, pop, edge swipe, and their ghosts) sets `data-motion-moving` while it moves, which drops the `backdrop-filter` of everything inside it until it settles. Do not stagger message rows or list rows in on open.
- **Mobile** has its own screens in `features/mobile` and must feel native in the installed PWA: `h-dvh`, `env(safe-area-inset-*)` padding on bars and sheets, 44px touch targets, `:active` press feedback, hover styles only under `(hover: hover)`, `native-scroll` on inner scrollers, and bottom sheets (`MobileActionSheet`) instead of centered menus. Tabs and sub-pages share `features/mobile/types.ts`. Surfaces use the `liquid-glass` / `liquid-glass-strong` utilities over `MobileAmbient`. Tab content must pad its bottom with `pb-(--tabbar-space)` (set on the `MobileDashboard` root) so the floating dock never covers the last row. In global.css, write `-webkit-backdrop-filter` **before** `backdrop-filter`: in the other order the minifier drops the standard property and Chromium shows no blur. Check both desktop and mobile when you change shared flows.
- **Loaders.** Use `components/loaders`, never a hand-made spinner: `RelayLoader` (the bubble-trace loader; `tone="current"` inside filled buttons), `PageLoader` for a screen or page with nothing to show yet, and `SkeletonRows` / `SkeletonMessages` for lists. Show a skeleton until the first fetch settles, not an empty state: the slices track that with `conversationsLoaded`, `messagesLoading[conversationId]`, `friendsLoaded`, `requestsLoaded` and `groupsLoaded`.
- **Desktop glass.** Desktop panels (rail, sidebars, chat area, friends, modals) use `glass-panel`: a dim liquid glass, roughly a third of the mobile `liquid-glass` light, so large surfaces on big screens do not glare. `DesktopAmbient` (static radial gradients in `ChatDashboard`) gives it colour to blur. Cards inside a panel reuse the sheen without another backdrop blur. Keep desktop white highlights faint; mobile keeps the brighter `liquid-glass`.
- Verify with `npx nx run @chat-app/chat-web:lint` and `npx next build` (from `apps/chat-web`).

## E2E tests

- Suites live in `apps/gateway/test/<domain>/*.e2e-spec.ts` and `apps/worker-service/test/`, with shared infra in `tools/e2e/` and config in `jest.e2e.config.js` (swc, `@chat-app/*` mapped to lib sources, v8 coverage, 85% global thresholds).
- Each suite boots the real `AppModule` (`createTestApp()` in `apps/gateway/test/utils/test-app.ts`, the same pipeline as `main.ts` through `configureApp()` in `src/setup-app.ts`) against real Postgres and Redis. Only external services are stubbed: `vibe-message` (mapped to `tools/e2e/mocks/vibe-message.ts`), SMTP and bucket HTTP calls. Throttling is off unless a suite passes `realThrottler: true`.
- Environment: `.env.test.example` (committed) plus an optional, git-ignored `.env.test` for local credentials. It lists every key on purpose, because `ConfigModule` also loads the root `.env`.
- `npm run test:e2e` goes through `tools/e2e/run-e2e.js`. Jest's global setup creates a fresh `DB_NAME` database (`relayflow-test` by default; the name must contain `e2e` or `test`), builds every table from the entities, runs the migrations and flushes `REDIS_DB`, which must not be 0. When the run ends the database is dropped and Redis flushed, even after failures, crashes or Ctrl+C. Set `E2E_KEEP_DB=true` to keep the database. Override `DB_NAME` and `REDIS_DB` to run two suites side by side, for example `DB_NAME=relayflow-test-b REDIS_DB=14 npm run test:e2e:fast`.
- Sign users in through the real flow (`createUser()` registers and verifies with the OTP from the queued email). Change user rows only through `updateUserRow()`, which also drops the Redis profile cache. Create fresh users per test and never assume an empty database.
- When a test exposes a bug, keep the assertion of correct behaviour as `it.failing` with a `// KNOWN BUG:` comment until the code is fixed.

## Conventions and guardrails

- Lint: `eslint.config.mjs` (`eqeqeq`, `prefer-const`, no unused vars except `_`-prefixed). A Husky + lint-staged pre-commit hook runs Prettier and `eslint --max-warnings=0` on staged files. Do not bypass it.
- Commits: Conventional Commits (`feat(gateway): …`, `refactor(worker-service): …`, `fix(chat-web): …`).
- Success responses are wrapped by `ResponseInterceptor` as `{ success: true, data, timestamp }`.
- **Errors.** `GlobalExceptionFilter` turns every error into one body:

  ```json
  { "success": false, "statusCode": 403, "errorCode": "group.not-a-member", "message": "You are not a member of this group", "errors": [{ "field": "email", "message": "..." }], "path": "/api/groups/...", "timestamp": "...", "correlationId": "<x-request-id>" }
  ```

  - `errors` appears only on `common.validation-error`.
  - 5xx responses never expose internal messages. The full error is logged under the same `correlationId`, which is also returned in the `x-request-id` header.

- **Throwing errors in the gateway.**
  - Use `throw CustomExceptionFactory.create(ErrorCodes.X)` from `app/common/exceptions/custom-exception.factory.ts`. Pass a message only when it adds detail, e.g. `create(ErrorCodes.FIELD_REQUIRED, 'Title is required')`.
  - Do not throw Nest's built-in exceptions, and do not hand-build error bodies.
  - Codes live in `@chat-app/shared-constants` (`ErrorCodes` plus `ERROR_DEFINITIONS` with each code's status and default message). Their format is `<domain>.<kebab-reason>`.
  - Codes are a client contract: add new codes, and never rename or reuse existing ones.
- **Reading errors in chat-web.** Use `error.response.data.message` for display. Branch on `error.response.data.errorCode` (compare with `ErrorCodes`), never on the message text.
- Never commit `.env` or real credentials. Read secrets only through `ConfigService` or the config schema.
- After any backend change: `npx nx build @chat-app/gateway` (and/or `@chat-app/worker-service`) plus lint, then `npm run test:e2e`. The e2e suites boot the real modules, so they also catch Nest DI errors that only show at startup.

## Keeping this file current

Update this file in the same change whenever you move folders, add a lib, queue or socket event, or change the auth model. When you add or change a REST endpoint, update `postman/RelayFlow.postman_collection.json` too.
