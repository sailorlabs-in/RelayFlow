import React from 'react';

import { PRESENCE_DOT_COLORS } from '@chat-app/shared-constants';

import { IconCheck, IconDoubleCheck } from '@/components/Icons';

/**
 * Still-life versions of the app's chat pieces. They follow the real rows
 * (MessageBubbleRow, MessageCompactRow) but need no store, socket or user, so
 * landing visitors download none of that. Styles: landing.css.
 */

export type Presence = keyof typeof PRESENCE_DOT_COLORS;

export function Avatar({
  name,
  presence,
  size = '2.25rem',
}: {
  name: string;
  presence?: Presence;
  size?: string;
}): React.JSX.Element {
  return (
    <span className="relative inline-flex shrink-0">
      <span
        className="lp-avatar"
        style={{ width: size, height: size, fontSize: `calc(${size} * 0.39)` }}
      >
        {name[0]}
      </span>
      {presence && (
        <span
          data-pip
          className="lp-pip absolute -right-0.5 -bottom-0.5"
          style={{ background: PRESENCE_DOT_COLORS[presence] }}
        />
      )}
    </span>
  );
}

/** One tick when sent, two when read. Both are there so they can cross-fade. */
export function Ticks(): React.JSX.Element {
  return (
    <span className="lp-stack">
      <span data-tick="sent" className="opacity-0">
        <IconCheck />
      </span>
      <span data-tick="read" className="text-(--lp-ink)">
        <IconDoubleCheck />
      </span>
    </span>
  );
}

export function TypingDots({
  isActive = false,
}: {
  /** Keeps the dots moving on their own, outside a scene. */
  isActive?: boolean;
}): React.JSX.Element {
  return (
    <span className="lp-typing" data-active={isActive || undefined}>
      <i />
      <i />
      <i />
    </span>
  );
}

export function Reaction({
  emoji,
  count,
  on = false,
}: {
  emoji: string;
  count?: number;
  on?: boolean;
}): React.JSX.Element {
  return (
    <span
      data-reaction
      data-on={on || undefined}
      className="lp-reaction px-2 py-1"
    >
      <span className="lp-reaction-emoji">{emoji}</span>
      {count && count > 1 ? count : null}
    </span>
  );
}

export function Quote({
  name,
  text,
}: {
  name: string;
  text: string;
}): React.JSX.Element {
  return (
    <span className="lp-quote mb-1 block">
      <span className="block font-semibold text-(--lp-ink)">{name}</span>
      <span className="block text-theme-muted">{text}</span>
    </span>
  );
}

interface BubbleProps {
  children: React.ReactNode;
  /** Sent by "you": accent bubble on the right. */
  out?: boolean;
  /** Shown above incoming messages in a group. */
  name?: string;
  time?: string;
  edited?: boolean;
  ticks?: boolean;
  quote?: { name: string; text: string };
  reactions?: React.ReactNode;
}

export function Bubble({
  children,
  out = false,
  name,
  time,
  edited = false,
  ticks = false,
  quote,
  reactions,
}: BubbleProps): React.JSX.Element {
  return (
    <div
      className={`flex items-start gap-2.5 ${
        out ? 'ml-auto flex-row-reverse pl-8' : 'pr-8'
      }`}
    >
      {name && <Avatar name={name} size="2rem" />}
      <div
        className={`flex min-w-0 flex-col ${out ? 'items-end' : 'items-start'}`}
      >
        {name && (
          <span className="mb-1 ml-1 text-[0.75rem] font-bold text-(--lp-ink)">
            {name}
          </span>
        )}
        {quote && <Quote {...quote} />}
        <div className={`lp-bubble ${out ? 'lp-bubble-out' : 'lp-bubble-in'}`}>
          {children}
        </div>
        {reactions && <div className="mt-1.5 flex gap-1">{reactions}</div>}
        {(time || edited || ticks) && (
          <span className="lp-meta mt-1 flex items-center gap-1.5 px-1">
            {time}
            {edited && <span data-edited>(edited)</span>}
            {ticks && <Ticks />}
          </span>
        )}
      </div>
    </div>
  );
}

/** A row in the flat text feed. */
export function FeedRow({
  name,
  roleColor,
  time,
  children,
}: {
  name: string;
  roleColor?: string;
  time: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div data-feed-row className="flex items-start gap-3">
      <Avatar name={name} size="2rem" />
      <div className="min-w-0 text-[0.9375rem] leading-snug">
        <span className="flex items-baseline gap-2">
          <span
            className={roleColor ? 'lp-role-name' : 'font-semibold'}
            style={
              roleColor
                ? ({ '--role': roleColor } as React.CSSProperties)
                : undefined
            }
          >
            {name}
          </span>
          <span className="lp-meta">{time}</span>
        </span>
        <span className="block">{children}</span>
      </div>
    </div>
  );
}

/** Where the relay line passes. Position it with utilities. */
export function RelayPoint({
  className,
}: {
  className: string;
}): React.JSX.Element {
  return (
    <span
      aria-hidden
      data-relay-point
      className={`lp-relay-point ${className}`}
    />
  );
}
