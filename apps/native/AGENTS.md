# AGENTS.md: RelayFlow native app (`apps/native`)

Guide and roadmap for agents working on the native client. Read the root `AGENTS.md` first, especially its "Native app" section. This file covers how the native app is built, the gotchas found so far, and what is left to port.

## Goal

A pure-Rust desktop client (Slint UI, no WebView) that looks and behaves **exactly** like `apps/chat-web`: same screens, layout, copy, colours, states and animations. Only the background work differs. Every screen is a port of a specific web component, and every web UI change must be mirrored here in the same change.

## Layout

```
apps/native/
  Cargo.toml                 workspace: relayflow-core, relayflow-app
  crates/relayflow-core/     UI-agnostic client: REST (client.rs), cookies (session.rs),
                             RSA-OAEP (crypto.rs), Socket.IO (realtime.rs), SQLite cache, models
    tests/live_auth.rs       #[ignore] smoke tests against a running gateway
  crates/relayflow-app/
    build.rs                 compiles ui/app.slint
    src/lib.rs               run_app: prefs, client, tokio runtime, binds features
    src/prefs.rs             prefs.json (theme mode/schema, time format, device id)
    src/toast.rs             showToast equivalent (success/info/warning/error)
    src/loaders.rs           RelayLoader streak geometry (the dash Slint paths lack)
    src/auth/mod.rs          authSlice thunks + reducers -> AuthState global
    src/chat/message_format.rs  role colour, emoji-only sizing, hot reactions
    ui/app.slint             shell: fonts, theme mode sync, AuthGate, Toaster
    ui/theme.slint           GENERATED from chat-web global.css (do not edit)
    ui/assets/icons/*.svg    GENERATED from chat-web components/Icons.tsx (do not edit)
    ui/assets/fonts/         Outfit (OFL), same font as the web
    ui/components/           icon, theme_switcher, toaster, glass_panel (glass-panel utility),
                             loaders (RelayLoader, PageLoader, SkeletonRows/Messages),
                             primitives (old, to be replaced)
    ui/auth/                 auth_gate, auth_ambient (drifting glows), six forms,
                             auth_fields, auth_state (globals)
    ui/chat/message_row.slint
tools/native/
  run-cargo.js               runs cargo from ~/.cargo/bin (used by nx targets)
  gen-theme.mjs              global.css theme variables -> ui/theme.slint
  gen-icons.mjs              Icons.tsx -> ui/assets/icons/*.svg
```

Commands (repo root): `npm run app` (run), `npm run app:lint` (clippy `-D warnings`), `npm run app:test`, `npm run app:build`. Live smoke tests: `node tools/native/run-cargo.js test -p relayflow-core --test live_auth -- --ignored` with the gateway on `RELAYFLOW_API_URL` (default `http://localhost:4001`).

## How to port a web screen

1. Read the web component, its hooks (especially `use*Motion.ts`) and the Tailwind classes and `global.css` utilities it uses.
2. Create `ui/<feature>/<component_name>.slint`. Put a header comment naming the web file, and quote the class list above each sub-component.
3. Translate sizes exactly: Tailwind spacing is 4px per unit (`p-3` = 12px), `rounded-xl` = 12px, `text-[13.5px]` = 13.5px, and the line height is 1.5 unless set.
4. Colours come only from `Theme` (regenerate it, never hand-edit). Fixed colours (emerald-600, Chromium checkbox blue) are written inline with a comment.
5. State that lives in a Redux slice becomes a Slint `global` (see `auth/auth_state.slint`). Rust implements its callbacks in `src/<feature>/mod.rs` and runs network calls with `AuthContext::run`-style helpers (tokio, then `slint::invoke_from_event_loop`).
6. Mirror motion (see Gotchas). Same durations; GSAP eases as cubic-beziers: power1.out `(0.25,0.46,0.45,0.94)`, power2.out `(0.215,0.61,0.355,1)`, power3.out `(0.165,0.84,0.44,1)`, expo-like `(0.16,1,0.3,1)`.
7. Check it: `npm run app:lint`, run the app, and screenshot it next to the web at the same window size.

## Gotchas learned so far

- **No translate transform.** Slint has `transform-scale` and rotation but no translate. Slide motion is done by animating `x`/`y` of an inner element inside a fixed wrapper (see `Reveal` in `auth_gate.slint` and `ToastCard`).
- **Replaying an entrance.** Set the animated properties instantly (an `animate` whose duration is `0ms` while a flag is off), then flip the flag and the targets one frame later with a 16ms `Timer` (see `play-stage` in `auth_gate.slint`). Entrances that run once can start from a `Timer` or `init`.
- **Keyframes** (for example the error shake) use a stepping `Timer` with a short `animate x`.
- **No backdrop blur.** Glass that floats over content (toasts, popovers) needs an opaque base, such as `Theme.bg-primary.mix(glass, 0.55)`, or the text behind shows through. Glass over plain backgrounds can stay translucent.
- **No rich text in `Text`.** `<strong>` inside a sentence is not reproduced yet (verify and 2FA subtitles). Revisit if Slint styled text becomes stable.
- **No `trim`/regex on strings.** Use `pure callback`s implemented in Rust (`AuthState.trim`, `digits-only`, `is-valid-username`).
- Elements inside `if` blocks cannot be referenced from outside (no `focus()` on a conditional input).
- Built-in member names cannot be reused (`focus`, `color` on a `Rectangle`); use names like `focus-input` and `link-color`.
- A drop shadow needs a `background` on the same element; children don't cast it.
- `ui/assets/logo.png` is a real PNG converted from the web's `logo.png`, which is actually a JPEG. Slint does not sniff formats.
- `Palette.color-scheme` (std-widgets) gives the OS scheme for `Theme.mode == "system"`.
- **No dash arrays on `Path`.** A dashed or traced stroke is built in Rust as its own path (`src/loaders.rs` flattens the bubble and returns the visible slice). `Path.commands` can be bound to a pure callback.
- **Looping keyframes** (loaders, skeleton sweep): compute them from `animation-tick()` (`mod(animation-tick() / 1ms, period) / period`). It redraws every frame while visible, so keep it to loaders and small areas. Long alternating drifts (the auth ambient) use an eased `t` that a `Timer` flips every period instead.
- **Radial gradient radius.** `@radial-gradient(circle, ...)` reaches 100% at the farthest corner (w/sqrt 2 for a square). CSS `closest-side` 100% is the 70.71% stop.
- **Glass.** `GlassPanel` (`components/glass_panel.slint`) is the `glass-panel` utility: tint, 155deg sheen, border, shadow and the 1px inset edge light. It is 28px round below 768px, like the web's mobile override.
- Cookies: only persistent cookies are saved (`cookies.json`), so "keep me signed in" off ends the session when the app closes, like the browser.
- react-toastify v11 defaults: `closeOnClick` false, pause on hover and on focus loss, new toasts appended at the bottom.

## Status

| Web feature                                                             | Native             | Notes                                                                                     |
| ----------------------------------------------------------------------- | ------------------ | ----------------------------------------------------------------------------------------- |
| Theme tokens (all 12 schemas, light/dark/system)                        | done (generated)   | `node tools/native/gen-theme.mjs` after CSS variable changes                              |
| Icons                                                                   | done (generated)   | `node tools/native/gen-icons.mjs` after Icons.tsx changes                                 |
| Toasts (AppToast.tsx)                                                   | done               | pause on window focus loss not wired (`Toasts.window-active`)                             |
| Auth: AuthGate + Login, SignUp, VerifyEmail, 2FA, Forgot, Reset         | done               | bold email in subtitles missing; reset token via `--reset-token` or a link with `?token=` |
| Auth ambient (drifting glows) and the glass-panel recipe                | done               | reduced motion is not wired (the web stops the drift under `prefers-reduced-motion`)      |
| Loaders (RelayLoader, PageLoader, SkeletonRows, SkeletonMessages)       | done               | PageLoader shows during the saved-session check; skeletons wait for the lists             |
| Session restore at startup                                              | done (`get_me`)    | web also hydrates `chat_user` offline; native shows PageLoader until the check finishes   |
| Message row (MessageBubbleRow + hover actions, reactions, context menu) | UI done, not wired | needs the chat store; reaction picker and profile popover not built                       |
| Everything else                                                         | not started        | see the roadmap                                                                           |

After sign-in the app shows a temporary "Signed in as … / Sign out" placeholder until the dashboard is ported.

## Roadmap (in order)

1. **Dashboard shell** (`features/dashboard/ChatDashboard.tsx`, `UpdateNoteModal`): rail, sidebar and main area layout, breakpoints, `MotionDirector` entrances and exits (`components/motion`). Replace the placeholder in `app.slint`.
2. **Realtime + store**: connect `RealtimeClient` after sign-in; a Rust store for DMs, groups, friends, presence and messages (the old agent's `state.rs` and `ui_sync.rs` were deleted, so start fresh); the socket event to UI updates mapping (`store/socketManager.ts`); the API cache rules (`utils/apiCache.ts`).
3. **Chat**: `ChatSidebar`, `ChatHeader`, `ChatArea` feed (wire `message_row.slint`, `MessageCompactRow`, date separators, typing indicator), `ChatInputArea` (composer, reply/edit bar, emoji picker, attachments), `MessageEditView`, `ReactionPickerModal`, `CustomizeHotReactionsModal`, `MessageContentRenderer` (markdown and code blocks, `CodeViewerModal`), `MessageMedia` and `MediaViewerModal`, `MemberProfilePopoverModal`, `ComposeModal`, `WelcomeHub`.
4. **Groups**: `GroupRail`, channels and sections, roles, members, invites, settings.
5. **Friends**: `FriendsDashboard`.
6. **Profile**: profile page tabs, theme schema picker (`ThemeTab`), retention settings, devices.
7. **Voice and DM calls**: `VoiceDashboard`, `CallOverlay`, participant cards (needs a native WebRTC stack).
8. **Admin**: admin tabs and modals (platform admins only).
9. **Notifications**: native OS notifications instead of web push (vibe-message), plus the in-app notification toast cards (`custom-inapp-toast-container`).
10. **Mobile layout** (`features/mobile`) and the Android entry point (removed with the old crate).
11. **Packaging**: installer, app icon, auto-update, a `relayflow://` link handler for reset and invite links.

## Commit and push

Small Conventional Commits scoped `native` (`feat(native): …`). Push each finished flow to both remotes, `origin` and `upstream`. A web change goes on its own branch merged into `master`, then the native twin follows on the native branch.
