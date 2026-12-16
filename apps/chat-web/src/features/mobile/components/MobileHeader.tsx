import React from 'react';

import type { MobileTab, ProfileSubPage } from '@/features/mobile/types';
import {
  MOBILE_TAB_TITLES,
  PROFILE_SUBPAGE_TITLES,
} from '@/features/mobile/types';

interface MobileHeaderProps {
  activeTab: MobileTab;
  profileSubPage: ProfileSubPage;
  setProfileSubPage: (page: ProfileSubPage) => void;
  setIsComposeOpen: (open: boolean) => void;
  setIsCreateGroupOpen: (open: boolean) => void;
  /** True once the content below has scrolled: the large title collapses. */
  isScrolled: boolean;
}

const BackChevron = (): React.JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="w-6 h-6 -ml-1.5"
  >
    <polyline points="15 18 9 12 15 6" />
  </svg>
);

const ComposeGlyph = (): React.JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="w-5.5 h-5.5"
  >
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
  </svg>
);

const PlusGlyph = (): React.JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    className="w-6 h-6"
  >
    <line x1="12" y1="5" x2="12" y2="19" />
    <line x1="5" y1="12" x2="19" y2="12" />
  </svg>
);

/**
 * Native-style navigation bar: translucent, padded under the status bar, with
 * a large title that folds into a small centered one once content scrolls.
 * Sub-pages get a back button and only the small title.
 */
export const MobileHeader = ({
  activeTab,
  profileSubPage,
  setProfileSubPage,
  setIsComposeOpen,
  setIsCreateGroupOpen,
  isScrolled,
}: MobileHeaderProps): React.JSX.Element => {
  const isSubPage = activeTab === 'profile' && profileSubPage !== 'root';
  const title = isSubPage
    ? PROFILE_SUBPAGE_TITLES[profileSubPage as Exclude<ProfileSubPage, 'root'>]
    : MOBILE_TAB_TITLES[activeTab];
  const showLargeTitle = !isSubPage && !isScrolled;

  const action =
    activeTab === 'chats' ? (
      <button
        type="button"
        onClick={() => setIsComposeOpen(true)}
        className="mobile-nav-action"
        aria-label="New message"
      >
        <ComposeGlyph />
      </button>
    ) : activeTab === 'groups' ? (
      <button
        type="button"
        onClick={() => setIsCreateGroupOpen(true)}
        className="mobile-nav-action"
        aria-label="Create group"
      >
        <PlusGlyph />
      </button>
    ) : null;

  return (
    <header
      className={`mobile-navbar relative z-30 shrink-0 pt-[env(safe-area-inset-top)] transition-[border-color,background-color] duration-200 border-b ${
        isScrolled || isSubPage
          ? 'border-(--border-muted) bg-theme-primary/80 backdrop-blur-xl'
          : 'border-transparent bg-theme-primary'
      }`}
    >
      {/* Compact bar: back button, small title, actions */}
      <div className="relative h-11 px-2 flex items-center justify-between">
        <div className="min-w-11 flex items-center">
          {isSubPage && (
            <button
              type="button"
              onClick={() => setProfileSubPage('root')}
              className="mobile-nav-back"
              aria-label="Back to settings"
            >
              <BackChevron />
              <span className="text-[16px]">Settings</span>
            </button>
          )}
        </div>

        <h1
          aria-hidden={showLargeTitle}
          className={`absolute left-1/2 -translate-x-1/2 max-w-[55%] truncate text-[16.5px] font-semibold text-theme-primary transition-opacity duration-200 ${
            showLargeTitle ? 'opacity-0' : 'opacity-100'
          }`}
        >
          {title}
        </h1>

        <div className="min-w-11 flex items-center justify-end">{action}</div>
      </div>

      {/* Large title folds away on scroll */}
      {!isSubPage && (
        <div
          className={`grid transition-[grid-template-rows,opacity] duration-250 ease-out ${
            showLargeTitle
              ? 'grid-rows-[1fr] opacity-100'
              : 'grid-rows-[0fr] opacity-0'
          }`}
        >
          <div className="overflow-hidden">
            <h2 className="px-4 pb-2 text-[32px] leading-[1.1] font-bold tracking-tight text-theme-primary">
              {title}
            </h2>
          </div>
        </div>
      )}
    </header>
  );
};
