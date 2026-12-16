import React, { useRef } from 'react';

import { Avatar } from '@/components/Avatar';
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
      className="mobile-tabbar relative z-40 shrink-0 flex items-stretch border-t border-(--border-muted) bg-theme-primary/80 backdrop-blur-xl pb-[max(env(safe-area-inset-bottom),6px)]"
    >
      {/* Active pill slides between tabs with a slight overshoot */}
      <span
        aria-hidden
        className="absolute top-1.5 w-16 h-8 rounded-full bg-(--theme-btn-active) pointer-events-none transition-[left] duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)]"
        style={{ left: `calc(${activeIndex} * 25% + 12.5% - 2rem)` }}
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
            className={`relative flex-1 flex flex-col items-center gap-0.5 pt-1.5 pb-1 bg-transparent border-none active:opacity-60 transition-colors duration-150 ${
              isActive ? 'text-(--accent-primary)' : 'text-theme-muted'
            }`}
          >
            <span className="tabbar-icon relative w-16 h-8 flex items-center justify-center">
              {tab === 'profile' ? (
                <span
                  className={`tabbar-avatar rounded-full ring-2 ${
                    isActive ? 'ring-(--accent-primary)' : 'ring-transparent'
                  }`}
                >
                  <Avatar
                    letter={(user.username ||
                      user.displayName ||
                      user.email)[0].toUpperCase()}
                    url={user.avatarThumbnailUrl || user.avatarUrl}
                    status={ownStatus}
                    size="xs"
                  />
                </span>
              ) : (
                glyph(TAB_ICONS[tab], isActive)
              )}
              {badge > 0 && (
                <span className="absolute top-0 right-2.5 min-w-4.5 h-4.5 px-1 rounded-full bg-(--danger) text-white text-[10.5px] font-bold leading-4.5 text-center shadow-sm">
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
