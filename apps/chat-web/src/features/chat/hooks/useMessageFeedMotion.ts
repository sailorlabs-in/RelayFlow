import type { RefObject } from 'react';
import { useLayoutEffect, useRef } from 'react';

import { gsap, prefersReducedMotion } from '@/components/motion/gsap';

interface FeedMessage {
  id: string;
  senderId?: string;
}

/**
 * Message feed motion. Rows carry `id="msg-<id>"`.
 * - Opening a conversation shows its messages at once: no cascade. The
 *   screen around the feed already animates, and staggering dozens of rows
 *   on top of it costs frames for nothing.
 * - A message appended at the end rises in briefly, leaning toward its
 *   sender's side.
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

    if (
      conversationChanged ||
      previousLast === lastId ||
      !feed ||
      !lastId ||
      prefersReducedMotion()
    ) {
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
        x: isOwn ? 12 : -12,
        y: 8,
        scale: 0.96,
        opacity: 0,
        transformOrigin: isOwn ? '100% 100%' : '0% 100%',
        // A CSS transition on the row would chase every GSAP frame.
        transition: 'none',
      },
      {
        x: 0,
        y: 0,
        scale: 1,
        opacity: 1,
        duration: 0.24,
        ease: 'power2.out',
        force3D: true,
        clearProps: 'transform,opacity,transition',
      },
    );
    // Runs per conversation and per newest message only.
  }, [conversationId, lastId]);
}
