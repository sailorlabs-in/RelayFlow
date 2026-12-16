import type { RefObject } from 'react';
import { useLayoutEffect, useRef } from 'react';

import { gsap, prefersReducedMotion } from '@/components/motion/gsap';

interface FeedMessage {
  id: string;
  senderId?: string;
}

/** How many of the newest rows cascade in when a conversation opens. */
const OPEN_CASCADE_ROWS = 14;

/**
 * Message feed motion. Rows carry `id="msg-<id>"`.
 * - Opening a conversation cascades the newest rows up from the bottom.
 * - A message appended at the end pops in from its own side: the sender's
 *   from the right, everyone else's from the left.
 * Older pages loaded at the top do not animate, so scrolling stays steady.
 */
export function useMessageFeedMotion(
  feedRef: RefObject<HTMLElement | null>,
  conversationId: string | null | undefined,
  messages: FeedMessage[],
  currentUserId: string | undefined,
): void {
  const shownConversation = useRef<string | null | undefined>(undefined);
  const lastSeenId = useRef<string | undefined>(undefined);
  const lastId = messages.length ? messages[messages.length - 1].id : undefined;

  useLayoutEffect(() => {
    const feed = feedRef.current;
    const conversationChanged = shownConversation.current !== conversationId;
    const previousLast = lastSeenId.current;

    // Wait for the first page before treating a conversation as shown.
    if (conversationChanged && !lastId) {
      return;
    }
    shownConversation.current = conversationId;
    lastSeenId.current = lastId;

    if (!feed || !lastId || prefersReducedMotion()) {
      return;
    }

    if (conversationChanged) {
      const rows = Array.from(
        feed.querySelectorAll<HTMLElement>('[id^="msg-"]'),
      ).slice(-OPEN_CASCADE_ROWS);
      gsap.fromTo(
        rows,
        { y: 26, opacity: 0, scale: 0.98 },
        {
          y: 0,
          opacity: 1,
          scale: 1,
          duration: 0.5,
          ease: 'power3.out',
          stagger: { each: 0.03, from: 'end' },
          clearProps: 'transform,opacity',
        },
      );
      return;
    }

    if (previousLast === lastId) {
      return;
    }

    const row = feed.querySelector<HTMLElement>(`#msg-${CSS.escape(lastId)}`);
    if (!row) {
      return;
    }
    const isOwn = messages[messages.length - 1].senderId === currentUserId;
    gsap.fromTo(
      row,
      {
        x: isOwn ? 48 : -48,
        y: 18,
        scale: 0.7,
        opacity: 0,
        rotation: isOwn ? 3 : -3,
        transformOrigin: isOwn ? '100% 100%' : '0% 100%',
      },
      {
        x: 0,
        y: 0,
        scale: 1,
        opacity: 1,
        rotation: 0,
        duration: 0.6,
        ease: 'back.out(1.9)',
        clearProps: 'transform,opacity',
      },
    );
    // Runs per conversation and per newest message only.
  }, [conversationId, lastId]);
}
