'use client';

import React from 'react';

import { Avatar } from '@/components/Avatar';
import type { User } from '@/store/slices/authSlice';
import type { FriendsTab } from '@/features/friends/hooks/useFriendsDirectory';
import type {
  FriendPerson,
  Presence,
} from '@/features/friends/utils/friendIdentity';
import {
  avatarOf,
  handleOf,
  initialOf,
  PRESENCE_LABEL,
  presenceColor,
  primaryName,
} from '@/features/friends/utils/friendIdentity';
import type { GlyphName } from './FriendsGlyph';
import { FriendsGlyph } from './FriendsGlyph';

/**
 * Building blocks of the friends screens. `layout` picks the desktop look
 * (compact rows inside the glass panel) or the mobile one (44px targets,
 * rows grouped in a liquid-glass card like the Chats tab).
 */
export type FriendsLayout = 'desktop' | 'mobile';

/* ── Tabs ─────────────────────────────────────────────────────────── */

export interface TabItem {
  id: FriendsTab;
  label: string;
  count?: number;
  /** Count drawn as an alert badge (requests waiting). */
  alert?: boolean;
}

export function FriendsTabs({
  items,
  active,
  onChange,
  layout,
}: {
  items: TabItem[];
  active: FriendsTab;
  onChange: (tab: FriendsTab) => void;
  layout: FriendsLayout;
}): React.JSX.Element {
  const mobile = layout === 'mobile';
  return (
    <div
      role="tablist"
      aria-label="Friends"
      className={
        mobile
          ? 'liquid-glass shadow-none! flex p-1 rounded-full'
          : 'friends-segment inline-flex p-1 rounded-[14px]'
      }
    >
      {items.map((item) => {
        const isActive = item.id === active;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(item.id)}
            className={`flex items-center justify-center gap-1.5 border-0 cursor-pointer font-semibold whitespace-nowrap transition-colors duration-150 ${
              mobile
                ? 'flex-1 h-10 px-2 rounded-full text-[14px] active:opacity-70'
                : 'h-8 px-3.5 rounded-[10px] text-[12.5px]'
            } ${
              isActive
                ? 'friends-segment-active text-theme-primary'
                : 'bg-transparent text-theme-muted hover:text-theme-primary'
            }`}
          >
            {item.label}
            {!!item.count && (
              <span
                className={`min-w-4.5 h-4.5 px-1 rounded-full text-[10.5px] font-bold leading-4.5 text-center ${
                  item.alert
                    ? 'bg-(--danger) text-white'
                    : 'bg-theme-input text-theme-muted'
                }`}
              >
                {item.count > 99 ? '99+' : item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ── Filter field ─────────────────────────────────────────────────── */

export function FilterField({
  value,
  onChange,
  placeholder,
  layout,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  layout: FriendsLayout;
}): React.JSX.Element {
  const mobile = layout === 'mobile';
  return (
    <label
      className={`flex items-center gap-2 text-theme-muted ${
        mobile
          ? 'liquid-glass shadow-none! h-11 px-4 rounded-full'
          : 'friends-field h-10 px-3.5 rounded-xl'
      }`}
    >
      <FriendsGlyph name="search" className="w-4 h-4" />
      <input
        type="search"
        enterKeyHint="search"
        autoCapitalize="none"
        autoCorrect="off"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`flex-1 min-w-0 h-full bg-transparent border-none outline-none text-theme-primary placeholder:text-theme-muted ${
          mobile ? 'text-[16px]' : 'text-[13.5px]'
        }`}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear"
          className={`grid place-items-center rounded-full border-0 bg-transparent text-theme-muted hover:text-theme-primary cursor-pointer ${
            mobile ? 'w-8 h-8 -mr-2' : 'w-6 h-6 -mr-1'
          }`}
        >
          <FriendsGlyph name="close" className="w-3.5 h-3.5" />
        </button>
      )}
    </label>
  );
}

/* ── Section label and list group ─────────────────────────────────── */

export function SectionLabel({
  children,
  count,
  layout,
}: {
  children: React.ReactNode;
  count?: number;
  layout: FriendsLayout;
}): React.JSX.Element {
  return (
    <h3
      className={`flex items-center gap-1.5 font-semibold uppercase text-theme-muted ${
        layout === 'mobile'
          ? 'px-4 mb-2 text-[12.5px] tracking-[0.06em]'
          : 'px-3 mb-1.5 text-[11px] tracking-[0.08em]'
      }`}
    >
      {children}
      {count !== undefined && (
        <span className="font-medium opacity-70">· {count}</span>
      )}
    </h3>
  );
}

/** Rows in one glass card on mobile; a plain stack on desktop. */
export function ListGroup({
  children,
  layout,
}: {
  children: React.ReactNode;
  layout: FriendsLayout;
}): React.JSX.Element {
  return layout === 'mobile' ? (
    <ul className="liquid-glass rounded-[26px] overflow-hidden flex flex-col m-0 p-0 list-none">
      {children}
    </ul>
  ) : (
    <ul className="flex flex-col gap-0.5 m-0 p-0 list-none">{children}</ul>
  );
}

/* ── Person summary (avatar + names + subtitle) ───────────────────── */

function PersonSummary({
  person,
  status,
  subtitle,
  layout,
}: {
  person: FriendPerson;
  status?: Presence;
  subtitle?: React.ReactNode;
  layout: FriendsLayout;
}): React.JSX.Element {
  const mobile = layout === 'mobile';
  const handle = handleOf(person);
  return (
    <>
      <span className={mobile ? 'list-avatar' : ''}>
        <Avatar
          letter={initialOf(person)}
          url={avatarOf(person)}
          status={status ?? 'offline'}
          size={mobile ? 'lg' : 'md'}
        />
      </span>
      <span className="flex-1 min-w-0 flex flex-col">
        <span className="flex items-baseline gap-1.5 min-w-0">
          <span
            className={`truncate font-semibold text-theme-primary ${
              mobile ? 'text-[16px]' : 'text-[14px]'
            }`}
          >
            {primaryName(person)}
          </span>
          {handle && (
            <span
              className={`truncate text-theme-muted ${
                mobile ? 'text-[13px]' : 'text-[12px]'
              }`}
            >
              {handle}
            </span>
          )}
        </span>
        {subtitle && (
          <span
            className={`truncate mt-0.5 ${mobile ? 'text-[13.5px]' : 'text-[12px]'}`}
          >
            {subtitle}
          </span>
        )}
      </span>
    </>
  );
}

export function PresenceText({ status }: { status: Presence }) {
  return (
    <span
      style={{
        color: status === 'offline' ? undefined : presenceColor(status),
      }}
      className={status === 'offline' ? 'text-theme-muted' : 'font-medium'}
    >
      {PRESENCE_LABEL[status]}
    </span>
  );
}

/* ── Buttons ──────────────────────────────────────────────────────── */

export function IconAction({
  icon,
  label,
  onClick,
  tone = 'neutral',
  layout,
}: {
  icon: GlyphName;
  label: string;
  onClick: () => void;
  tone?: 'neutral' | 'danger';
  layout: FriendsLayout;
}): React.JSX.Element {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`grid place-items-center border-0 cursor-pointer transition-colors duration-150 text-theme-muted ${
        layout === 'mobile'
          ? 'w-11 h-11 rounded-full bg-transparent active:bg-theme-input'
          : `friends-icon-btn w-8.5 h-8.5 rounded-[10px] ${
              tone === 'danger'
                ? 'hover:text-(--danger) hover:bg-(--danger-bg)'
                : 'hover:text-theme-primary'
            }`
      }`}
    >
      <FriendsGlyph name={icon} className="w-4 h-4" />
    </button>
  );
}

export function PillButton({
  children,
  onClick,
  variant = 'primary',
  layout,
  disabled,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'ghost' | 'danger';
  layout: FriendsLayout;
  disabled?: boolean;
}): React.JSX.Element {
  const size =
    layout === 'mobile'
      ? 'h-9 px-4 rounded-full text-[14px]'
      : 'h-8 px-3.5 rounded-[10px] text-[12.5px]';
  const look =
    variant === 'primary'
      ? 'btn-send text-white border-0'
      : variant === 'danger'
        ? 'bg-transparent text-(--danger) border border-(--danger-border) hover:bg-(--danger-bg)'
        : 'friends-ghost-btn text-theme-secondary hover:text-theme-primary';
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick?.();
      }}
      className={`inline-flex items-center justify-center gap-1.5 font-semibold whitespace-nowrap cursor-pointer active:scale-[0.97] transition-[transform,background-color,color] duration-100 disabled:opacity-60 disabled:cursor-default ${size} ${look}`}
    >
      {children}
    </button>
  );
}

/** A non-interactive state label in place of an action ("Friends", "Requested"). */
export function StateTag({
  children,
  layout,
}: {
  children: React.ReactNode;
  layout: FriendsLayout;
}): React.JSX.Element {
  return (
    <span
      className={`inline-flex items-center gap-1 font-semibold text-theme-muted whitespace-nowrap ${
        layout === 'mobile' ? 'text-[13.5px] px-2' : 'text-[12px] px-2'
      }`}
    >
      {children}
    </span>
  );
}

/* ── Rows ─────────────────────────────────────────────────────────── */

/**
 * A friend. Desktop: selecting shows the profile panel; message and remove
 * sit on the right. Mobile: tapping opens the chat; remove is trailing.
 */
export function FriendRow({
  friend,
  status,
  selected,
  onSelect,
  onMessage,
  onRemove,
  layout,
}: {
  friend: User;
  status: Presence;
  selected?: boolean;
  onSelect?: () => void;
  onMessage: () => void;
  onRemove: () => void;
  layout: FriendsLayout;
}): React.JSX.Element {
  const summary = (
    <PersonSummary
      person={friend}
      status={status}
      subtitle={<PresenceText status={status} />}
      layout={layout}
    />
  );

  if (layout === 'mobile') {
    return (
      <li className="not-first:border-t border-(--glass-border)">
        <div className="flex items-center gap-1 pl-3 pr-1.5">
          <button
            type="button"
            onClick={onMessage}
            aria-label={`Message ${primaryName(friend)}`}
            className="flex-1 min-w-0 flex items-center gap-3 py-2.5 bg-transparent border-0 text-left cursor-pointer active:opacity-70 transition-opacity duration-100"
          >
            {summary}
          </button>
          <IconAction
            icon="userMinus"
            label={`Remove ${primaryName(friend)}`}
            onClick={onRemove}
            layout="mobile"
          />
        </div>
      </li>
    );
  }

  return (
    <li>
      <div
        role="button"
        tabIndex={0}
        aria-pressed={selected}
        onClick={onSelect}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect?.();
          }
        }}
        className={`friends-row group flex items-center gap-3 px-3 py-2.5 rounded-[14px] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-(--accent-ring) ${
          selected ? 'friends-row-selected' : ''
        }`}
      >
        {summary}
        <span className="flex items-center gap-1.5 opacity-60 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150">
          <IconAction
            icon="message"
            label={`Message ${primaryName(friend)}`}
            onClick={onMessage}
            layout="desktop"
          />
          <IconAction
            icon="userMinus"
            label={`Remove ${primaryName(friend)}`}
            onClick={onRemove}
            tone="danger"
            layout="desktop"
          />
        </span>
      </div>
    </li>
  );
}

/** Someone found in Add friend, or a pending request, with its actions. */
export function PersonRow({
  person,
  subtitle,
  actions,
  layout,
}: {
  person: FriendPerson;
  subtitle?: React.ReactNode;
  actions: React.ReactNode;
  layout: FriendsLayout;
}): React.JSX.Element {
  const mobile = layout === 'mobile';
  return (
    <li
      className={
        mobile ? 'not-first:border-t border-(--glass-border)' : undefined
      }
    >
      <div
        className={`flex items-center gap-3 ${
          mobile
            ? 'pl-3 pr-3 py-2.5'
            : 'friends-row friends-row-static px-3 py-2.5 rounded-[14px]'
        }`}
      >
        <PersonSummary person={person} subtitle={subtitle} layout={layout} />
        <span className="flex items-center gap-2 shrink-0">{actions}</span>
      </div>
    </li>
  );
}

/* ── Empty state ──────────────────────────────────────────────────── */

export function EmptyState({
  icon,
  title,
  body,
  action,
  layout,
}: {
  icon: GlyphName;
  title: string;
  body?: React.ReactNode;
  action?: React.ReactNode;
  layout: FriendsLayout;
}): React.JSX.Element {
  const mobile = layout === 'mobile';
  return (
    <div
      className={`flex flex-col items-center text-center ${
        mobile ? 'px-8 pt-14 pb-6' : 'px-6 py-16'
      }`}
    >
      <span
        className={`grid place-items-center rounded-full text-(--accent-primary) mb-4 ${
          mobile ? 'liquid-glass w-18 h-18' : 'friends-card w-16 h-16'
        }`}
      >
        <FriendsGlyph name={icon} className={mobile ? 'w-8 h-8' : 'w-7 h-7'} />
      </span>
      <p
        className={`m-0 font-semibold text-theme-primary ${
          mobile ? 'text-[17px]' : 'text-[15px]'
        }`}
      >
        {title}
      </p>
      {body && (
        <p
          className={`m-0 mt-1 text-theme-muted max-w-xs leading-relaxed ${
            mobile ? 'text-[14px]' : 'text-[13px]'
          }`}
        >
          {body}
        </p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
