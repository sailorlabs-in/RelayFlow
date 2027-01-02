/**
 * What `/` shows: the chat app or the landing page.
 *
 * The session is an httpOnly cookie that page scripts cannot read, and the
 * refresh cookie is only sent to /api/auth, so neither the server nor the
 * client can tell for sure. The saved `chat_user` profile is the best early
 * hint: with it we open the app, and the app shows sign-in if the session
 * turns out to have ended.
 *
 * The same rule runs twice. HOME_VIEW_SCRIPT runs in <head> before first
 * paint and sets `data-home-view="app"` on <html>, which hides the landing
 * markup (landing.css). HomeGate then reads `readHomeView()` once React is up.
 */
export type HomeView = 'app' | 'landing';

/** Links that only the app can handle: password reset and opened pushes. */
const APP_PARAMS = ['token', 'notificationConvoId'];

/** True when the URL asks for the app, whoever is visiting. */
export const hasAppParams = (has: (name: string) => boolean): boolean =>
  APP_PARAMS.some(has);

export function hasSavedProfile(): boolean {
  try {
    return Boolean(JSON.parse(localStorage.getItem('chat_user') || 'null'));
  } catch {
    return false;
  }
}

/** Running from the home screen or as an installed desktop app. */
function isInstalledApp(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function readHomeView(): HomeView {
  const params = new URLSearchParams(window.location.search);
  return hasAppParams((name) => params.has(name)) ||
    hasSavedProfile() ||
    isInstalledApp()
    ? 'app'
    : 'landing';
}

/** Where a page that needs an account sends someone it cannot show. */
export const signedOutRoute = (): '/' | '/login' =>
  hasSavedProfile() ? '/' : '/login';

/** readHomeView as an inline script. Keep the two in step. */
export const HOME_VIEW_SCRIPT = `
  try {
    if (location.pathname === '/') {
      var saved = null;
      try { saved = JSON.parse(localStorage.getItem('chat_user') || 'null'); } catch (_) {}
      if (saved || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true) {
        document.documentElement.setAttribute('data-home-view', 'app');
      }
    }
  } catch (_) {}
`;
