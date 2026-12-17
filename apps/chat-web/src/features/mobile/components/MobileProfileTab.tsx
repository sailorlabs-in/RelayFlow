import React, { useEffect, useRef } from 'react';

import type { ProfileSubPage } from '@/features/mobile/types';
import { useAppDispatch, useAppSelector } from '@/store';
import { Avatar } from '@/components/Avatar';
import { IconLogout } from '@/components/Icons';
import { PRESENCE_STATUS_DETAILS } from '@chat-app/shared-constants';
import {
  updateUserStatusOptimistic,
  updateUserProfile,
} from '@/store/slices/authSlice';
import { socketUpdateUserStatus } from '@/store/slices/chatSlice';
import { socketManager } from '@/store/socketManager';
import { showToast } from '@/utils/toast';
import { ProfileSettingsContent } from '@/app/profile/page';
import { gsap, useMotion } from '@/components/motion/gsap';
import { useGhostExit } from '@/components/motion/ghost';

/**
 * A settings page pushed over the list: it slides in from the right and,
 * when it closes, a copy slides back out while the list returns. The copy
 * stays inside <main>, under the floating tab bar.
 */
const SubPageScreen = ({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element => {
  const ref = useRef<HTMLDivElement>(null);
  useMotion(
    (page) => {
      // No glass blur while the page moves (global.css).
      page.dataset.motionMoving = '1';
      gsap.from(page, {
        xPercent: 100,
        duration: 0.32,
        ease: 'power3.out',
        force3D: true,
        clearProps: 'transform',
        onComplete: () => delete page.dataset.motionMoving,
      });
      return () => delete page.dataset.motionMoving;
    },
    { scope: ref },
  );
  useGhostExit(
    ref,
    (ghost, tl) => {
      ghost.dataset.motionMoving = '1';
      tl.to(ghost, {
        xPercent: 100,
        duration: 0.28,
        ease: 'power3.out',
        force3D: true,
      });
    },
    { host: () => ref.current?.closest('main') ?? null, zIndex: 20 },
  );
  return (
    <div
      ref={ref}
      className="h-full flex flex-col overflow-hidden px-3 pt-2 pb-(--tabbar-space)"
    >
      {children}
    </div>
  );
};

const IconClock = (): React.JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    className="w-[18px] h-[18px]"
  >
    <circle cx="12" cy="12" r="10" />
    <polyline points="12 6 12 12 16 14" />
  </svg>
);

const IconUser = (): React.JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    className="w-[18px] h-[18px]"
  >
    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
    <circle cx="12" cy="7" r="4" />
  </svg>
);

const IconPalette = (): React.JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    className="w-[18px] h-[18px]"
  >
    <path d="M12 22C17.5228 22 22 17.5228 22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 14.7255 3.09032 17.1962 4.85857 19C5.01445 19.1559 5.06822 19.3868 4.99513 19.5962C4.78696 20.1941 4.95473 20.8624 5.43625 21.2828C5.91777 21.7032 6.6027 21.7779 7.15949 21.4746C7.37583 21.3567 7.63665 21.3789 7.83143 21.531C9.06646 21.8349 10.514 22 12 22Z" />
    <circle cx="7.5" cy="10.5" r="1.5" fill="currentColor" />
    <circle cx="11.5" cy="7.5" r="1.5" fill="currentColor" />
    <circle cx="16.5" cy="9.5" r="1.5" fill="currentColor" />
  </svg>
);

const IconActivity = (): React.JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    className="w-[18px] h-[18px]"
  >
    <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
  </svg>
);

const IconBell = (): React.JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    className="w-[18px] h-[18px]"
  >
    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
    <path d="M13.73 21a2 2 0 0 1-3.46 0" />
  </svg>
);

const IconMegaphone = (): React.JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    className="w-[18px] h-[18px]"
  >
    <path d="M11 5L6 9H2v6h4l5 4V5z" />
    <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
    <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
  </svg>
);

const IconChevronRight = (): React.JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.5"
    className="w-4 h-4 opacity-50"
  >
    <polyline points="9 18 15 12 9 6" />
  </svg>
);

interface MobileProfileTabProps {
  ownStatus: string;
  handleLogout: () => void;
  profileSubPage: ProfileSubPage;
  setProfileSubPage: (page: ProfileSubPage) => void;
}

const SETTINGS_ROWS: {
  id: Exclude<ProfileSubPage, 'root'>;
  label: string;
  tint: string;
  icon: React.ReactNode;
}[] = [
  { id: 'account', label: 'Account', tint: '#3b82f6', icon: <IconUser /> },
  { id: 'theme', label: 'Appearance', tint: '#a855f7', icon: <IconPalette /> },
  { id: 'status', label: 'Status', tint: '#10b981', icon: <IconActivity /> },
  {
    id: 'notifications',
    label: 'Notifications',
    tint: '#ef4444',
    icon: <IconBell />,
  },
  {
    id: 'retention',
    label: 'Data & Retention',
    tint: '#f59e0b',
    icon: <IconClock />,
  },
  {
    id: 'update-notes',
    label: 'Update Notes',
    tint: '#0ea5e9',
    icon: <IconMegaphone />,
  },
];

export const MobileProfileTab = ({
  ownStatus,
  handleLogout,
  profileSubPage,
  setProfileSubPage,
}: MobileProfileTabProps): React.JSX.Element => {
  const dispatch = useAppDispatch();
  const { user } = useAppSelector((s) => s.auth);

  // Coming back from a sub-page, the list eases in from the left (a pop).
  const rootRef = useRef<HTMLDivElement>(null);
  const lastPage = useRef(profileSubPage);
  useMotion(
    (root) => {
      if (profileSubPage !== 'root' || lastPage.current === 'root') {
        return undefined;
      }
      root.dataset.motionMoving = '1';
      gsap.from(root, {
        xPercent: -18,
        opacity: 0.5,
        duration: 0.3,
        ease: 'power3.out',
        force3D: true,
        clearProps: 'transform,opacity',
        onComplete: () => delete root.dataset.motionMoving,
      });
      return () => delete root.dataset.motionMoving;
    },
    { scope: rootRef, dependencies: [profileSubPage] },
  );
  // Recorded after the motion (layout) effect has read it, and even while
  // the list is not mounted.
  useEffect(() => {
    lastPage.current = profileSubPage;
  }, [profileSubPage]);

  const handleUpdateStatus = async (statusId: string) => {
    if (!user) {
      return;
    }
    try {
      dispatch(updateUserStatusOptimistic(statusId));
      dispatch(
        socketUpdateUserStatus({
          userId: user.id,
          status: statusId,
          autoStatus: 'online',
        }),
      );
      socketManager.updateStatus(statusId);
      await dispatch(updateUserProfile({ status: statusId })).unwrap();
      showToast.success(`Status updated to ${statusId}`);
    } catch (err) {
      console.error('Failed to save status:', err);
      showToast.error('Failed to save status changes.');
    }
  };

  if (!user) {
    return <React.Fragment />;
  }

  if (profileSubPage !== 'root') {
    return (
      <SubPageScreen>
        <ProfileSettingsContent
          isModal={false}
          isMobileView={true}
          activeTab={profileSubPage}
          onSignOut={handleLogout}
          onClose={() => setProfileSubPage('root')}
          onSaveSuccess={() => setProfileSubPage('root')}
        />
      </SubPageScreen>
    );
  }

  return (
    <div
      ref={rootRef}
      className="native-scroll h-full px-4 pb-(--tabbar-space)"
    >
      {/* Identity */}
      <div className="flex flex-col items-center text-center pt-2 pb-6">
        <div className="hero-avatar">
          <Avatar
            letter={(user.username ||
              user.displayName ||
              user.email)[0].toUpperCase()}
            url={user.avatarThumbnailUrl || user.avatarUrl}
            status={ownStatus}
            size="lg"
          />
        </div>
        <h2 className="mt-2 text-[22px] font-bold text-theme-primary leading-tight">
          {user.displayName || user.username || 'You'}
        </h2>
        <p className="text-[14px] text-theme-muted mt-0.5">
          {user.username ? `@${user.username}` : user.email}
        </p>
        <button
          type="button"
          onClick={() => setProfileSubPage('account')}
          className="liquid-glass mt-3 h-9 px-5 rounded-full text-(--accent-primary) text-[13.5px] font-semibold active:scale-95 transition-transform duration-100"
        >
          Edit profile
        </button>
      </div>

      {/* Presence */}
      <h3 className="px-4 pb-1.5 text-[12.5px] uppercase tracking-wide text-theme-muted">
        Presence
      </h3>
      <div className="liquid-glass rounded-[24px] overflow-hidden mb-6">
        {PRESENCE_STATUS_DETAILS.map((status, i) => {
          const isCurrent = ownStatus === status.id;
          return (
            <button
              key={status.id}
              type="button"
              onClick={() => handleUpdateStatus(status.id)}
              className="w-full flex items-center gap-3 pl-4 bg-transparent border-0 text-left active:bg-white/8 transition-colors duration-100"
            >
              <span
                className="w-3 h-3 rounded-full shrink-0"
                style={{ backgroundColor: status.color }}
              />
              <span
                className={`flex-1 flex items-center justify-between h-12 pr-4 ${
                  i > 0 ? 'border-t border-(--border-muted)' : ''
                }`}
              >
                <span className="text-[16px] text-theme-primary">
                  {status.name}
                </span>
                {isCurrent && (
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="w-5 h-5 text-(--accent-primary)"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </span>
            </button>
          );
        })}
      </div>

      {/* Settings */}
      <h3 className="px-4 pb-1.5 text-[12.5px] uppercase tracking-wide text-theme-muted">
        Settings
      </h3>
      <div className="liquid-glass rounded-[24px] overflow-hidden mb-6">
        {SETTINGS_ROWS.map((item, i) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setProfileSubPage(item.id)}
            className="w-full flex items-center gap-3 pl-4 bg-transparent border-0 text-left active:bg-white/8 transition-colors duration-100"
          >
            <span
              className="w-7.5 h-7.5 rounded-lg flex items-center justify-center text-white shrink-0 [&_svg]:w-4.5 [&_svg]:h-4.5"
              style={{ backgroundColor: item.tint }}
            >
              {item.icon}
            </span>
            <span
              className={`flex-1 flex items-center justify-between h-12 pr-3 ${
                i > 0 ? 'border-t border-(--border-muted)' : ''
              }`}
            >
              <span className="text-[16px] text-theme-primary">
                {item.label}
              </span>
              <span className="text-theme-muted">
                <IconChevronRight />
              </span>
            </span>
          </button>
        ))}
      </div>

      {/* Sign out */}
      <div className="liquid-glass rounded-[24px] overflow-hidden">
        <button
          type="button"
          onClick={handleLogout}
          className="w-full h-12 flex items-center justify-center gap-2 bg-transparent border-0 text-[16px] text-(--danger) active:bg-white/8 transition-colors duration-100"
        >
          <IconLogout />
          <span>Sign out</span>
        </button>
      </div>
    </div>
  );
};
