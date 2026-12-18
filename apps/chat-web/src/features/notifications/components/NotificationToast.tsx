'use client';

import React from 'react';
import { toast } from 'react-toastify';

import { IconHash, IconMessageDm, IconUserPlus } from '@/components/Icons';
import { showToast } from '@/utils/toast';

/**
 * In-app notification card for foreground pushes (useNotificationClient).
 * It is a standard toast (components/AppToast.tsx): same glass card, close
 * button, progress line and motion, toned by kind. Styles: "In-app
 * notification cards" in global.css.
 */

export type NotificationKind = 'dm' | 'group' | 'mention' | 'friend';

interface NotificationToastProps {
  kind: NotificationKind;
  /** Who it is from; also gives the avatar initial. */
  senderName: string;
  /** Small coloured line above the name: "Direct message", "#general · Team". */
  context: string;
  message: React.ReactNode;
}

const KIND_GLYPH: Record<NotificationKind, React.ReactNode> = {
  dm: <IconMessageDm />,
  group: <IconHash />,
  mention: '@',
  friend: <IconUserPlus size={10} />,
};

export function NotificationToast({
  kind,
  senderName,
  context,
  message,
}: NotificationToastProps): React.JSX.Element {
  const initial = senderName.trim().charAt(0).toUpperCase() || '?';
  return (
    <div className="rf-notif">
      <span className="rf-notif-avatar" aria-hidden>
        <span className="rf-notif-initial">{initial}</span>
        <span className="rf-notif-kind">{KIND_GLYPH[kind]}</span>
      </span>
      <span className="rf-notif-text">
        <span className="rf-notif-context">{context}</span>
        <span className="rf-notif-title">{senderName}</span>
        <span className="rf-notif-message">{message}</span>
      </span>
    </div>
  );
}

/**
 * Shows a notification card. With onNavigate the whole card opens the thread
 * (and closes itself); the close button never navigates.
 */
export function showNotificationToast(
  props: NotificationToastProps & { onNavigate?: () => void },
): void {
  const { onNavigate, ...card } = props;
  const toastId = `notif-${card.kind}-${Date.now()}`;
  showToast.notification(<NotificationToast {...card} />, {
    toastId,
    icon: false,
    className: [
      'custom-inapp-toast-container',
      `rf-notif-toast--${card.kind}`,
      onNavigate ? 'rf-notif-toast--link' : '',
    ]
      .filter(Boolean)
      .join(' '),
    onClick: onNavigate
      ? () => {
          onNavigate();
          toast.dismiss(toastId);
        }
      : undefined,
  });
}
