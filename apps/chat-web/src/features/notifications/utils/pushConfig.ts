/** Push settings with no SDK import, so any page can use them cheaply. */
export const PUSH_BASE_URL = 'https://vibemessage.sailorlabs.in/api';
export const PUSH_SW_PATH = '/push-sw.js';
export const PUSH_APP_ID = process.env.NEXT_PUBLIC_VIBE_APP_ID;

/**
 * Service worker URL with the settings the worker needs to call vibe-message
 * (delivery, click and dismiss tracking, subscription refresh). It must match
 * the URL the SDK registers: another URL on the same scope replaces the worker.
 */
export const PUSH_SW_URL = PUSH_APP_ID
  ? `${PUSH_SW_PATH}?baseUrl=${encodeURIComponent(PUSH_BASE_URL)}&appId=${encodeURIComponent(PUSH_APP_ID)}`
  : PUSH_SW_PATH;
