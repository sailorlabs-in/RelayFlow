/**
 * Stand-in for the vibe-message SDK (mapped in jest.e2e.config.js). Records
 * every push instead of calling the real service. `failInit` / `failNext`
 * make the next client creation or send throw, to exercise error handling.
 */
export interface SentNotification {
  notificationData: {
    title: string;
    body: string;
    icon?: string;
    click_action?: string;
    data?: Record<string, unknown>;
  };
  externalUsers: string[];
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
  return {
    async notification(payload: SentNotification) {
      if (vibeMock.failNext) {
        vibeMock.failNext = false;
        throw new Error('vibe-message send failed (e2e stub)');
      }
      vibeMock.sent.push(payload);
      return { success: true, delivered: payload.externalUsers.length };
    },
  };
}
