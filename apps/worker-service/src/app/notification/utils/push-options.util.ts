import type { NotificationData, SendOptions } from 'vibe-message';

/** The metadata fields that decide how a push is delivered. */
export interface PushMetadata extends Record<string, unknown> {
  type?: string;
  conversationId?: string;
  messageId?: string;
  requestId?: string;
  isMention?: boolean | string;
}

interface PushOptions {
  /** Extra content fields, merged into `notificationData`. */
  content: Pick<NotificationData, 'tag' | 'renotify' | 'actions' | 'vibrate'>;
  delivery: Pick<SendOptions, 'ttl' | 'urgency' | 'collapseKey'>;
}

/** A call nobody can answer any more should not ring an offline device later. */
const CALL_TTL_SECONDS = 45;
const VOICE_TTL_SECONDS = 10 * 60;
const TEST_TTL_SECONDS = 60;

/**
 * Picks the vibe-message content and delivery options for a push.
 *
 * Pushes that share a `tag` replace each other on screen, so each conversation
 * keeps one notification. Mentions get their own, so later chatter never hides
 * them. `urgency: 'high'` also bypasses the app's quiet hours, so only calls
 * and the test push use it.
 */
export function buildPushOptions(
  metadata: PushMetadata | null | undefined,
): PushOptions {
  const { type, conversationId, messageId, requestId, isMention } =
    metadata ?? {};

  switch (type) {
    case 'dm_call':
      return {
        content: {
          tag: `call-${conversationId}`,
          renotify: true,
          vibrate: [300, 150, 300, 150, 300],
        },
        delivery: { ttl: CALL_TTL_SECONDS, urgency: 'high' },
      };
    case 'voice_ping':
      return {
        content: { tag: `voice-${conversationId}`, renotify: true },
        delivery: { ttl: VOICE_TTL_SECONDS },
      };
    case 'voice_active':
      return {
        content: { tag: `voice-${conversationId}` },
        delivery: { ttl: VOICE_TTL_SECONDS, urgency: 'low' },
      };
    case 'friend_request':
      return { content: { tag: `friend-${requestId}` }, delivery: {} };
    case 'test_notification':
      return {
        content: { tag: 'test', renotify: true },
        delivery: { ttl: TEST_TTL_SECONDS, urgency: 'high' },
      };
  }

  if (conversationId && messageId) {
    const actions = [{ action: 'reply', title: 'Reply' }];
    if (isMention === true || isMention === 'true') {
      return {
        content: { tag: `mention-${messageId}`, actions },
        delivery: {},
      };
    }
    return {
      content: {
        tag: `conversation-${conversationId}`,
        renotify: true,
        actions,
      },
      // Collapse keys allow 32 characters: exactly a UUID without its dashes.
      delivery: {
        collapseKey: conversationId.replace(/-/g, '').slice(0, 32),
      },
    };
  }

  return { content: { tag: type || 'relayflow' }, delivery: {} };
}
