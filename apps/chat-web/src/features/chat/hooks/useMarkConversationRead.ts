'use client';

import { useEffect, useState } from 'react';

import { useAppSelector } from '@/store';
import { socketManager } from '@/store/socketManager';

function isTabVisible(): boolean {
  return (
    typeof document !== 'undefined' && document.visibilityState === 'visible'
  );
}

/** True while this tab is visible (the server counts a hidden tab as away). */
function useTabVisible(): boolean {
  const [visible, setVisible] = useState(isTabVisible);
  useEffect(() => {
    const update = () => setVisible(isTabVisible());
    document.addEventListener('visibilitychange', update);
    update();
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  return visible;
}

/**
 * Marks the open conversation as read while the user can see it: whenever its
 * newest message is from someone else and not yet read by this user, and the
 * tab is visible. That covers opening a thread (also from a notification, when
 * the server may still think the user is away and skip the read on join), a
 * message arriving while the thread is open, and returning to a hidden tab.
 * The server answers with messages.read, which marks the messages locally, so
 * each message is sent at most once per visible stretch.
 */
export function useMarkConversationRead(
  conversationId: string | null | undefined,
): void {
  const userId = useAppSelector((s) => s.auth.user?.id);
  const unreadMessageId = useAppSelector((s) => {
    if (!conversationId || !userId) {
      return null;
    }
    const msgs = s.chat.messages[conversationId];
    const last = msgs?.[msgs.length - 1];
    if (!last || last.senderId === userId) {
      return null;
    }
    const readByMe = last.readBy?.some((r) => r.userId === userId);
    return last.isRead || readByMe ? null : last.id;
  });
  const visible = useTabVisible();

  useEffect(() => {
    if (conversationId && unreadMessageId && visible) {
      socketManager.markMessagesAsRead(conversationId);
    }
  }, [conversationId, unreadMessageId, visible]);
}
