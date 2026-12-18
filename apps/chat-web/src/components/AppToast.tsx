'use client';

import React from 'react';
import type { CloseButtonProps, IconProps } from 'react-toastify';
import { cssTransition, ToastContainer } from 'react-toastify';

import {
  IconAlertCircle,
  IconAlertTriangle,
  IconCheck,
  IconInfoCircle,
  IconX,
} from '@/components/Icons';

/**
 * Look and motion of the standard toasts (showToast in utils/toast.ts),
 * rendered by AppToastContainer in app/layout.tsx. Styling lives in
 * global.css under "Toasts": a glass card tinted by the toast type
 * (--rf-toast-tone), an icon badge, a hover close button and a thin
 * progress line. The in-app notification cards
 * (features/notifications/components/NotificationToast.tsx) reuse all of it.
 */

/** Slides in from the right with a slight scale, fades out to the right. */
export const toastTransition = cssTransition({
  enter: 'rf-toast-enter',
  exit: 'rf-toast-exit',
  collapseDuration: 220,
});

export function ToastIcon({ type }: IconProps): React.JSX.Element | null {
  const glyph =
    type === 'success' ? (
      <IconCheck />
    ) : type === 'error' ? (
      <IconAlertCircle />
    ) : type === 'warning' ? (
      <IconAlertTriangle />
    ) : type === 'info' ? (
      <IconInfoCircle />
    ) : null;
  if (!glyph) {
    return null;
  }
  return (
    <span className="rf-toast-icon" aria-hidden>
      {glyph}
    </span>
  );
}

export function ToastCloseButton({
  closeToast,
  ariaLabel,
}: CloseButtonProps): React.JSX.Element {
  return (
    <button
      type="button"
      className="rf-toast-close"
      aria-label={ariaLabel ?? 'Close notification'}
      onClick={(e) => {
        e.stopPropagation();
        closeToast(e);
      }}
    >
      <IconX size={12} />
    </button>
  );
}

/** The app-wide toast container: top-right, 7s auto close, progress line. */
export function AppToastContainer(): React.JSX.Element {
  return (
    <ToastContainer
      position="top-right"
      autoClose={7000}
      hideProgressBar={false}
      transition={toastTransition}
      icon={ToastIcon}
      closeButton={ToastCloseButton}
    />
  );
}
