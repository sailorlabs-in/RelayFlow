import type { PresenceStatus } from '@chat-app/shared-constants';
import { PRESENCE_DOT_COLORS } from '@chat-app/shared-constants';
import React, { useRef } from 'react';

import { gsap, useMotion } from '@/components/motion/gsap';
import type { MobileTab } from '@/features/mobile/types';
import { MOBILE_TABS } from '@/features/mobile/types';
import { useAppDispatch, useAppSelector } from '@/store';
import { setActiveConversation } from '@/store/slices/chatSlice';

interface MobileFooterProps {
  activeTab: MobileTab;
  setActiveTab: (tab: MobileTab) => void;
  setSelectedGroupId: (id: string | null) => void;
  ownStatus: string;
}

const glyph = (path: React.ReactNode, filled: boolean): React.JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    fill={filled ? 'currentColor' : 'none'}
    fillOpacity={filled ? 0.18 : 0}
    stroke="currentColor"
    strokeWidth={filled ? 2.2 : 1.9}
    strokeLinecap="round"
    strokeLinejoin="round"
    className="w-6.5 h-6.5"
  >
    {path}
  </svg>
);

const TAB_ICONS: Record<Exclude<MobileTab, 'profile'>, React.ReactNode> = {
  chats: (
    <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z" />
  ),
  groups: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="2" />
      <rect x="14" y="3" width="7" height="7" rx="2" />
      <rect x="3" y="14" width="7" height="7" rx="2" />
      <rect x="14" y="14" width="7" height="7" rx="2" />
    </>
  ),
  friends: (
    <>
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </>
  ),
};

/**
 * The "You" tab's avatar. Sized here rather than through .avatar-base so the
 * photo always fills a 26px circle; the active ring is an outline that hugs
 * that circle with a small gap, and the presence dot sits on its edge.
 */
const TabAvatar = ({
  letter,
  url,
  status,
  active,
}: {
  letter: string;
  url?: string;
  status: string;
  active: boolean;
}): React.JSX.Element => (
  <span className="relative block size-6.5 shrink-0">
    <span
      className={`block size-full overflow-hidden rounded-full bg-linear-135 from-(--accent-primary) to-(--accent-secondary) text-white text-[11px] font-bold leading-6.5 text-center outline-2 outline-offset-2 transition-[outline-color] duration-200 ${
        active ? 'outline-(--accent-primary)' : 'outline-transparent'
      }`}
    >
      {url ? (
        <img
          src={url}
          alt=""
          draggable={false}
          className="block size-full object-cover"
        />
      ) : (
        letter
      )}
    </span>
    <span
      aria-hidden
      className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-(--bg-primary)"
      style={{
        background:
          PRESENCE_DOT_COLORS[status as PresenceStatus] ??
          PRESENCE_DOT_COLORS.offline,
      }}
    />
  </span>
);

const TAB_LABELS: Record<MobileTab, string> = {
  chats: 'Chats',
  groups: 'Groups',
  friends: 'Friends',
  profile: 'You',
};

/**
 * Native tab bar: full width, translucent, padded above the home indicator.
 * A soft pill slides behind the active tab and its icon springs on select.
 */
export const MobileFooter = ({
  activeTab,
  setActiveTab,
  setSelectedGroupId,
  ownStatus,
}: MobileFooterProps): React.JSX.Element => {
  const dispatch = useAppDispatch();
  const { user } = useAppSelector((s) => s.auth);
  const { conversations, pendingRequests } = useAppSelector((s) => s.chat);
  const barRef = useRef<HTMLElement>(null);
  const activeIndex = MOBILE_TABS.indexOf(activeTab);

  // The active icon springs when its tab is chosen (not on first render).
  const shownIndex = useRef<number | null>(null);
  useMotion(
    (bar) => {
      const previous = shownIndex.current;
      shownIndex.current = activeIndex;
      if (previous === null || previous === activeIndex) {
        return;
      }
      const icon =
        bar.querySelectorAll<HTMLElement>('.tabbar-icon')[activeIndex];
      gsap.fromTo(
        icon,
        { scale: 0.7, y: 3 },
        { scale: 1, y: 0, duration: 0.6, ease: 'back.out(3)' },
      );
    },
    { scope: barRef, dependencies: [activeIndex] },
  );

  if (!user) {
    return <React.Fragment />;
  }

  const unreadCount = conversations.filter((c) => {
    const lastMsg = c.lastMessage;
    return lastMsg && lastMsg.senderId !== user.id && !lastMsg.isRead;
  }).length;
  const requestCount = pendingRequests?.incoming?.length ?? 0;
  const badges: Partial<Record<MobileTab, number>> = {
    chats: unreadCount,
    friends: requestCount,
  };

  const select = (tab: MobileTab) => {
    if (tab === 'chats') {
      dispatch(setActiveConversation(null));
    }
    if (tab !== 'groups') {
      setSelectedGroupId(null);
    }
    setActiveTab(tab);
  };

  return (
    <nav
      ref={barRef}
      role="tablist"
      aria-label="Main"
      className="mobile-tabbar liquid-glass-strong relative z-40 shrink-0 mx-4 mb-[max(env(safe-area-inset-bottom),14px)] h-16 flex items-stretch rounded-[32px] p-1"
    >
      {/* Glass lens slides between tabs with a slight overshoot. Tabs share
          the bar's content box: its width minus the 4px padding each side. */}
      <span
        aria-hidden
        className="absolute top-1 bottom-1 w-[calc(25%-6px)] rounded-[28px] pointer-events-none bg-(--theme-btn-active) shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_4px_14px_rgba(0,0,0,0.18)] transition-[left] duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)]"
        style={{ left: `calc(${activeIndex} * (25% - 2px) + 6px)` }}
      />
      {MOBILE_TABS.map((tab) => {
        const isActive = tab === activeTab;
        const badge = badges[tab] ?? 0;
        return (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => select(tab)}
            className={`relative z-10 flex-1 flex flex-col items-center justify-center gap-0.5 bg-transparent border-none rounded-[28px] active:scale-95 transition-[color,transform] duration-150 ${
              isActive ? 'text-(--accent-primary)' : 'text-theme-muted'
            }`}
          >
            <span className="tabbar-icon relative w-12 h-7 flex items-center justify-center">
              {tab === 'profile' ? (
                <TabAvatar
                  letter={(user.username ||
                    user.displayName ||
                    user.email)[0].toUpperCase()}
                  url={user.avatarThumbnailUrl || user.avatarUrl}
                  status={ownStatus}
                  active={isActive}
                />
              ) : (
                glyph(TAB_ICONS[tab], isActive)
              )}
              {badge > 0 && (
                <span className="absolute -top-1 right-0 min-w-4.5 h-4.5 px-1 rounded-full bg-(--danger) text-white text-[10.5px] font-bold leading-4.5 text-center shadow-sm">
                  {badge > 99 ? '99+' : badge}
                </span>
              )}
            </span>
            <span
              className={`text-[10.5px] leading-none ${
                isActive ? 'font-semibold' : 'font-medium'
              }`}
            >
              {TAB_LABELS[tab]}
            </span>
          </button>
        );
      })}
    </nav>
  );
};
