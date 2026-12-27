import { initNotificationClient, type NotificationClient } from 'vibe-message';

const PUSH_BASE_URL = 'https://vibemessage.sailorlabs.in/api';
const PUSH_SW_PATH = '/push-sw.js';
const PUSH_APP_ID = process.env.NEXT_PUBLIC_VIBE_APP_ID;
const PUSH_PUBLIC_KEY = process.env.NEXT_PUBLIC_VIBE_PUBLIC_KEY;

/**
 * Service worker URL with the settings the worker needs to call vibe-message
 * (delivery, click and dismiss tracking, subscription refresh). It must match
 * the URL the SDK registers: another URL on the same scope replaces the worker.
 */
export const PUSH_SW_URL = PUSH_APP_ID
  ? `${PUSH_SW_PATH}?baseUrl=${encodeURIComponent(PUSH_BASE_URL)}&appId=${encodeURIComponent(PUSH_APP_ID)}`
  : PUSH_SW_PATH;

let globalClient: NotificationClient | null = null;

/** The vibe-message client singleton, or null when push is not configured. */
export function getNotificationClient(): NotificationClient | null {
  if (globalClient || typeof window === 'undefined') {
    return globalClient;
  }

  if (!PUSH_APP_ID || !PUSH_PUBLIC_KEY) {
    console.warn(
      'Vibe Message credentials are not set. Web push notifications are disabled.',
    );
    return null;
  }

  try {
    globalClient = initNotificationClient({
      appId: PUSH_APP_ID,
      publicKey: PUSH_PUBLIC_KEY,
      baseUrl: PUSH_BASE_URL,
    });
  } catch (error) {
    console.error(
      'Failed to initialize Vibe Message notification client:',
      error,
    );
  }
  return globalClient;
}

/**
 * Registers this browser for `externalUserId` (`<userId>:<deviceId>`). When
 * another user was signed in on this browser, their registration is removed.
 */
export function registerPushDevice(
  client: NotificationClient,
  externalUserId: string,
): Promise<void> {
  return client.login(externalUserId, {
    serviceWorkerPath: PUSH_SW_PATH,
    serviceWorkerScope: '/',
  });
}
