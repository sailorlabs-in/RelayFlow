import React, { useRef } from 'react';

import { gsap, prefersReducedMotion } from '@/components/motion/gsap';

export interface SheetAction {
  label: string;
  icon?: React.ReactNode;
  destructive?: boolean;
  onSelect: () => void;
}

interface MobileActionSheetProps {
  title?: string;
  subtitle?: string;
  actions: SheetAction[];
  onClose: () => void;
}

/** Drag distance (px) past which releasing the sheet dismisses it. */
const DISMISS_DISTANCE = 90;

/**
 * Bottom action sheet in the native style: grabber, grouped actions, and a
 * separate Cancel button, padded above the home indicator. It slides up on
 * open (MotionDirector treats it as a sheet) and can be dragged down to
 * dismiss.
 */
export function MobileActionSheet({
  title,
  subtitle,
  actions,
  onClose,
}: MobileActionSheetProps): React.JSX.Element {
  const sheetRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ startY: number; startT: number; dy: number } | null>(
    null,
  );

  const close = () => {
    const sheet = sheetRef.current;
    if (!sheet || prefersReducedMotion()) {
      onClose();
      return;
    }
    // This sheet animates itself out; MotionDirector must not replay it.
    sheet.dataset.motionExited = '1';
    gsap.to(backdropRef.current, { opacity: 0, duration: 0.25 });
    gsap.to(sheet, {
      yPercent: 100,
      duration: 0.3,
      ease: 'power3.in',
      onComplete: onClose,
    });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    drag.current = { startY: e.clientY, startT: performance.now(), dy: 0 };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current || !sheetRef.current) {
      return;
    }
    const dy = e.clientY - drag.current.startY;
    // Pulling up meets resistance; pulling down follows the finger.
    drag.current.dy = dy > 0 ? dy : dy / 6;
    gsap.set(sheetRef.current, { y: drag.current.dy });
  };

  const onPointerUp = () => {
    const state = drag.current;
    drag.current = null;
    if (!state || !sheetRef.current) {
      return;
    }
    const velocity = state.dy / Math.max(performance.now() - state.startT, 1);
    if (state.dy > DISMISS_DISTANCE || velocity > 0.6) {
      close();
      return;
    }
    gsap.to(sheetRef.current, {
      y: 0,
      duration: 0.45,
      ease: 'elastic.out(1, 0.8)',
    });
  };

  return (
    <div className="fixed inset-0 z-9999">
      <div
        ref={backdropRef}
        className="absolute inset-0 bg-black/35 backdrop-blur-[2px] animate-fade-in"
        onClick={close}
      />
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={title || 'Actions'}
        className="mobile-sheet animate-slide-up absolute inset-x-0 bottom-0 flex flex-col gap-2 px-2 pt-2 pb-[max(env(safe-area-inset-bottom),8px)]"
      >
        <div className="liquid-glass-strong rounded-[26px] overflow-hidden">
          {/* Grabber + title: the drag handle */}
          <div
            className="touch-none select-none pt-2 pb-3 px-4 flex flex-col items-center cursor-grab"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            <span className="w-9 h-1.25 rounded-full bg-theme-muted/40 mb-2.5" />
            {title && (
              <span className="text-[13px] font-semibold text-theme-primary truncate max-w-full">
                {title}
              </span>
            )}
            {subtitle && (
              <span className="text-[12px] text-theme-muted mt-0.5 text-center">
                {subtitle}
              </span>
            )}
          </div>
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              onClick={() => {
                action.onSelect();
                onClose();
              }}
              className={`w-full flex items-center justify-center gap-2.5 h-14 border-0 border-t border-(--border-muted) bg-transparent text-[17px] active:bg-white/8 transition-colors duration-100 ${
                action.destructive
                  ? 'text-(--danger)'
                  : 'text-(--accent-primary)'
              }`}
            >
              {action.icon}
              <span>{action.label}</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={close}
          className="w-full h-14 liquid-glass-strong rounded-[26px] text-[17px] font-semibold text-(--accent-primary) active:bg-white/8 transition-colors duration-100"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
