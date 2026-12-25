/**
 * Stand-in for the vibe-message SDK (mapped in jest.e2e.config.js). Records
 * every push instead of calling the real service. `failInit` / `failNext`
 * make the next client creation or send throw, to exercise error handling.
 */
export interface SentNotification {
  notificationData?: {
    title: string;
    body: string;
    icon?: string;
    click_action?: string;
    data?: Record<string, unknown>;
    tag?: string;
    renotify?: boolean;
    timestamp?: number;
    vibrate?: number[];
    actions?: { action: string; title: string }[];
  };
  /** Set instead of `notificationData` by `silentNotification`. */
  data?: Record<string, unknown>;
  externalUsers: string[];
  ttl?: number;
  urgency?: string;
  collapseKey?: string;
  idempotencyKey?: string;
}

export const vibeMock = {
  sent: [] as SentNotification[],
  failInit: false,
  failNext: false,
  reset(): void {
    this.sent.length = 0;
    this.failInit = false;
    this.failNext = false;
  },
};

export function initServerClient(_options: {
  appId: string;
  secretKey: string;
}) {
  if (vibeMock.failInit) {
    throw new Error('vibe-message init failed (e2e stub)');
  }
  const send = async (payload: SentNotification) => {
    if (vibeMock.failNext) {
      vibeMock.failNext = false;
      throw new Error('vibe-message send failed (e2e stub)');
    }
    vibeMock.sent.push(payload);
    return {
      notificationId: vibeMock.sent.length,
      sent: payload.externalUsers.length,
      failed: 0,
      message: 'sent (e2e stub)',
    };
  };
  return { notification: send, silentNotification: send };
}
