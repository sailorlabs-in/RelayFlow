import { initNotificationClient, type NotificationClient } from 'vibe-message';

import { PUSH_APP_ID, PUSH_BASE_URL, PUSH_SW_PATH } from './pushConfig';

const PUSH_PUBLIC_KEY = process.env.NEXT_PUBLIC_VIBE_PUBLIC_KEY;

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
