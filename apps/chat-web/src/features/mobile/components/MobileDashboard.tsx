import React, { useState, useEffect, useRef } from 'react';
import { useAppDispatch, useAppSelector } from '@/store';
import { FriendsDashboard } from '@/features/friends/components/FriendsDashboard';
import { IconTrash, IconLogout } from '@/components/Icons';
import {
  setActiveConversation,
  deleteConversation,
  toggleMuteConversation,
} from '@/store/slices/chatSlice';
import {
  setActiveGroup,
  setActiveChannel,
  removeGroupMember,
  deleteGroup,
  updateGroupNotificationPref,
} from '@/store/slices/groupsSlice';
import { showToast } from '@/utils/toast';
import { ConfirmationModal } from '@/components/ConfirmationModal';

// Subcomponents
import { MobileHeader } from './MobileHeader';
import { MobileFooter } from './MobileFooter';
import { MobileChatsTab } from './MobileChatsTab';
import { MobileGroupsTab } from './MobileGroupsTab';
import { MobileProfileTab } from './MobileProfileTab';
import { MobileVoiceOverlay } from './MobileVoiceOverlay';
import { MobileChatAreaWrapper } from './MobileChatAreaWrapper';
import { MobileActionSheet } from './MobileActionSheet';
import { MobileAmbient } from './MobileAmbient';
import type { SheetAction } from './MobileActionSheet';
import { useMobileBackHandler } from '@/features/mobile/hooks/useMobileBackHandler';
import type { MobileTab, ProfileSubPage } from '@/features/mobile/types';
import { MOBILE_TABS } from '@/features/mobile/types';
import { gsap, useMotion } from '@/components/motion/gsap';

interface MobileDashboardProps {
  ownStatus: string;
  handleLogout: () => void;
  isProfileOpen: boolean;
  setIsProfileOpen: (open: boolean) => void;
  isComposeOpen: boolean;
  setIsComposeOpen: (open: boolean) => void;
  isCreateGroupOpen: boolean;
  setIsCreateGroupOpen: (open: boolean) => void;
  isCreateChannelOpen: boolean;
  setIsCreateChannelOpen: (open: boolean) => void;
  setCreateChannelSectionId: (sectionId: string | undefined) => void;
  isCreateSectionOpen: boolean;
  setIsCreateSectionOpen: (open: boolean) => void;
  setSectionToEdit: (section: any | null) => void;
  isGroupSettingsOpen: boolean;
  setIsGroupSettingsOpen: (open: boolean) => void;
  isChannelSettingsOpen: boolean;
  setIsChannelSettingsOpen: (open: boolean) => void;
  isInviteMembersOpen: boolean;
  setIsInviteMembersOpen: (open: boolean) => void;
  isMembersListOpen: boolean;
  setIsMembersListOpen: (open: boolean) => void;
  onEditChannel: (channel: any) => void;
  confirmModal: any;
  setConfirmModal: (modal: any) => void;
  showUpdateNoteModal: boolean;
  setShowUpdateNoteModal: (show: boolean) => void;
}

export const MobileDashboard = ({
  ownStatus,
  handleLogout,
  isProfileOpen,
  setIsProfileOpen,
  isComposeOpen,
  setIsComposeOpen,
  isCreateGroupOpen,
  setIsCreateGroupOpen,
  isCreateChannelOpen,
  setIsCreateChannelOpen,
  setCreateChannelSectionId,
  isCreateSectionOpen,
  setIsCreateSectionOpen,
  setSectionToEdit,
  isGroupSettingsOpen,
  setIsGroupSettingsOpen,
  isChannelSettingsOpen,
  setIsChannelSettingsOpen,
  isInviteMembersOpen,
  setIsInviteMembersOpen,
  isMembersListOpen,
  setIsMembersListOpen,
  onEditChannel,
  confirmModal,
  setConfirmModal,
  showUpdateNoteModal,
  setShowUpdateNoteModal,
}: MobileDashboardProps): React.JSX.Element => {
  const dispatch = useAppDispatch();
  const { user } = useAppSelector((s) => s.auth);
  const { activeConversationId, mutedConversationIds } = useAppSelector(
    (s) => s.chat,
  );

  const { groups: rawGroups, activeChannelId } = useAppSelector(
    (s) => s.groups,
  );
  const groups = Array.isArray(rawGroups) ? rawGroups : [];

  const [activeTab, setActiveTab] = useState<MobileTab>('chats');

  // Selected Group State (used to track local selections in tab footer)
  const [, setSelectedGroupId] = useState<string | null>(null);

  // Mobile Settings Navigation
  const [profileSubPage, setProfileSubPage] = useState<ProfileSubPage>('root');

  // The nav bar's large title folds once the current screen scrolls.
  const [isScrolled, setIsScrolled] = useState(false);
  useEffect(() => {
    setIsScrolled(false);
  }, [activeTab, profileSubPage]);

  // Mobile Context Menu for hold gesture
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    type: 'chat' | 'group';
    id: string;
  } | null>(null);

  // Mobile Confirmation Dialog
  const [localConfirmModal, setLocalConfirmModal] = useState<{
    title: string;
    message: string;
    onConfirm: () => void;
  } | null>(null);

  // Mobile Quit Confirmation Dialog
  const [isQuitModalOpen, setIsQuitModalOpen] = useState(false);

  const handleQuitApp = () => {
    setIsQuitModalOpen(false);
    if (typeof window === 'undefined') {
      return;
    }

    // 1. Android / iOS WebView or Cordova / Capacitor exit
    const nav = navigator as any;
    if (nav?.app?.exitApp && typeof nav.app.exitApp === 'function') {
      nav.app.exitApp();
      return;
    }

    // 2. Standard window.close()
    try {
      window.close();
    } catch {
      // ignore
    }

    // 3. Self-window close trick
    try {
      window.open('', '_self', '');
      window.close();
    } catch {
      // ignore
    }

    // 4. Pop back in browser history to exit the webapp
    setTimeout(() => {
      try {
        window.history.go(-2);
      } catch {
        try {
          window.history.back();
        } catch {
          // ignore
        }
      }
    }, 100);
  };

  // Hold gesture refs & handlers
  const touchTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const isLongPressRef = useRef(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const handleTouchMove = (e: React.TouchEvent) => {
    const start = touchStartRef.current;
    const touch = e.touches[0];
    if (!start || !touch || !touchTimeoutRef.current) {
      return;
    }
    // A scroll is not a long-press.
    if (Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > 10) {
      clearTimeout(touchTimeoutRef.current);
      touchTimeoutRef.current = null;
    }
  };

  const handleTouchStart = (
    type: 'chat' | 'group',
    id: string,
    e: React.TouchEvent,
  ) => {
    // Only capture primary touch
    if (e.touches.length > 1) {
      return;
    }
    const touch = e.touches[0];
    const clientX = touch.clientX;
    const clientY = touch.clientY;
    isLongPressRef.current = false;
    touchStartRef.current = { x: clientX, y: clientY };

    if (touchTimeoutRef.current) {
      clearTimeout(touchTimeoutRef.current);
    }

    touchTimeoutRef.current = setTimeout(() => {
      isLongPressRef.current = true;
      setContextMenu({
        x: clientX,
        y: clientY,
        type,
        id,
      });
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(50);
      }
    }, 450);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchTimeoutRef.current) {
      clearTimeout(touchTimeoutRef.current);
      touchTimeoutRef.current = null;
    }
    if (isLongPressRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  // Sync isDMMode based on tab changes or active items
  useEffect(() => {
    setProfileSubPage('root');
    if (activeTab === 'chats') {
      dispatch(setActiveChannel(null));
      dispatch(setActiveGroup(null));
    } else if (activeTab === 'groups') {
      dispatch(setActiveConversation(null));
    } else if (activeTab === 'friends') {
      dispatch(setActiveChannel(null));
      dispatch(setActiveGroup(null));
    } else {
      dispatch(setActiveConversation(null));
      dispatch(setActiveChannel(null));
      dispatch(setActiveGroup(null));
    }
  }, [activeTab, dispatch]);

  const showDMChat =
    (activeTab === 'chats' || activeTab === 'friends') &&
    !!activeConversationId &&
    activeConversationId !== 'friends';
  const showChannelChat = activeTab === 'groups' && !!activeChannelId;
  const showChatArea = showDMChat || showChannelChat;

  useMobileBackHandler({
    enabled: true,
    activeTab,
    setActiveTab,
    showChatArea,
    onCloseChat: () => {
      dispatch(setActiveConversation(null));
      dispatch(setActiveChannel(null));
    },
    profileSubPage,
    setProfileSubPage,
    contextMenu,
    setContextMenu,
    localConfirmModal,
    setLocalConfirmModal,
    confirmModal,
    setConfirmModal,
    isQuitModalOpen,
    setIsQuitModalOpen,
    isMembersListOpen,
    setIsMembersListOpen,
    isComposeOpen,
    setIsComposeOpen,
    isCreateGroupOpen,
    setIsCreateGroupOpen,
    isCreateChannelOpen,
    setIsCreateChannelOpen,
    isCreateSectionOpen,
    setIsCreateSectionOpen,
    isInviteMembersOpen,
    setIsInviteMembersOpen,
    isGroupSettingsOpen,
    setIsGroupSettingsOpen,
    isChannelSettingsOpen,
    setIsChannelSettingsOpen,
    isProfileOpen,
    setIsProfileOpen,
    showUpdateNoteModal,
    setShowUpdateNoteModal,
  });

  // Screen transitions: tabs slide toward the side they sit on, and coming
  // back from a chat the list eases in from the left like a navigation pop.
  const tabPaneRef = useRef<HTMLDivElement>(null);
  const shownScreen = useRef<{ tab: MobileTab; inChat: boolean } | null>(null);
  useMotion(
    (pane) => {
      const previous = shownScreen.current;
      shownScreen.current = { tab: activeTab, inChat: showChatArea };
      if (!previous || showChatArea) {
        return undefined;
      }
      // No glass blur while the pane moves (global.css).
      const settle = () => delete pane.dataset.motionMoving;
      if (previous.inChat) {
        pane.dataset.motionMoving = '1';
        gsap.from(pane, {
          xPercent: -18,
          opacity: 0.5,
          duration: 0.3,
          ease: 'power3.out',
          force3D: true,
          clearProps: 'transform,opacity',
          onComplete: settle,
        });
        return settle;
      }
      if (previous.tab === activeTab) {
        return undefined;
      }
      const dir =
        MOBILE_TABS.indexOf(activeTab) > MOBILE_TABS.indexOf(previous.tab)
          ? 1
          : -1;
      pane.dataset.motionMoving = '1';
      gsap.from(pane, {
        x: dir * 24,
        opacity: 0,
        duration: 0.24,
        ease: 'power2.out',
        force3D: true,
        clearProps: 'transform,opacity',
        onComplete: settle,
      });
      return settle;
    },
    { scope: tabPaneRef, dependencies: [activeTab, showChatArea] },
  );

  if (!user) {
    return <div className="h-dvh w-full bg-theme-primary" />;
  }

  const sheetActions: SheetAction[] = [];
  let sheetTitle = '';
  if (contextMenu?.type === 'chat') {
    const convoId = contextMenu.id;
    sheetTitle = 'Chat options';
    sheetActions.push(
      {
        label: mutedConversationIds.includes(convoId)
          ? 'Unmute notifications'
          : 'Mute notifications',
        onSelect: () =>
          dispatch(
            toggleMuteConversation({
              conversationId: convoId,
              userId: user.id,
            }),
          ),
      },
      {
        label: 'Delete conversation',
        icon: <IconTrash />,
        destructive: true,
        onSelect: () =>
          setLocalConfirmModal({
            title: 'Delete Chat',
            message:
              'Are you sure you want to delete this conversation and all messages for both participants?',
            onConfirm: async () => {
              try {
                await dispatch(deleteConversation(convoId)).unwrap();
                showToast.success('Conversation deleted.');
              } catch {
                showToast.error('Failed to delete conversation.');
              } finally {
                setLocalConfirmModal(null);
              }
            },
          }),
      },
    );
  } else if (contextMenu?.type === 'group') {
    const targetGroup = groups.find((g) => g.id === contextMenu.id);
    if (targetGroup) {
      const isTargetOwner = targetGroup.ownerId === user.id;
      const targetPref =
        targetGroup.members?.find((m) => m.userId === user.id)
          ?.notificationPref || 'all';
      sheetTitle = targetGroup.name;
      sheetActions.push({
        label: targetPref === 'none' ? 'Unmute group' : 'Mute group',
        onSelect: () =>
          dispatch(
            updateGroupNotificationPref({
              groupId: targetGroup.id,
              userId: user.id,
              notificationPref: targetPref === 'none' ? 'all' : 'none',
            }),
          ),
      });
      sheetActions.push(
        isTargetOwner
          ? {
              label: 'Delete group',
              icon: <IconTrash />,
              destructive: true,
              onSelect: () =>
                setLocalConfirmModal({
                  title: 'Delete Server',
                  message: `Are you sure you want to delete "${targetGroup.name}"? This will delete all channels and messages permanently.`,
                  onConfirm: async () => {
                    try {
                      await dispatch(deleteGroup(targetGroup.id)).unwrap();
                      showToast.success(
                        `Server "${targetGroup.name}" deleted.`,
                      );
                    } catch {
                      showToast.error('Failed to delete server.');
                    } finally {
                      setLocalConfirmModal(null);
                    }
                  },
                }),
            }
          : {
              label: 'Leave group',
              icon: <IconLogout />,
              destructive: true,
              onSelect: () =>
                setLocalConfirmModal({
                  title: 'Leave Server',
                  message: `Are you sure you want to leave "${targetGroup.name}"?`,
                  onConfirm: async () => {
                    try {
                      await dispatch(
                        removeGroupMember({
                          groupId: targetGroup.id,
                          userId: user.id,
                        }),
                      ).unwrap();
                      showToast.success(`You left "${targetGroup.name}".`);
                    } catch {
                      showToast.error('Failed to leave server.');
                    } finally {
                      setLocalConfirmModal(null);
                    }
                  },
                }),
            },
      );
    }
  }

  // Active Chat Screen overlay
  if (showChatArea) {
    return (
      <React.Fragment>
        <MobileChatAreaWrapper
          setIsComposeOpen={setIsComposeOpen}
          isMembersListOpen={isMembersListOpen}
          setIsMembersListOpen={setIsMembersListOpen}
          setLocalConfirmModal={setLocalConfirmModal}
        />
        {localConfirmModal && (
          <ConfirmationModal
            isOpen={true}
            title={localConfirmModal.title}
            message={localConfirmModal.message}
            confirmLabel="Confirm"
            cancelLabel="Cancel"
            onConfirm={localConfirmModal.onConfirm}
            onCancel={() => setLocalConfirmModal(null)}
            type="danger"
          />
        )}
      </React.Fragment>
    );
  }

  return (
    <div
      className="relative isolate flex flex-col h-dvh w-full bg-theme-primary overflow-hidden text-theme-primary select-none"
      style={
        {
          // Room the floating tab bar takes at the bottom of each tab, set
          // here so screens never lose it to a stale or missing stylesheet.
          '--tabbar-space': 'calc(96px + env(safe-area-inset-bottom, 0px))',
        } as React.CSSProperties
      }
    >
      <MobileAmbient />
      <MobileHeader
        activeTab={activeTab}
        profileSubPage={profileSubPage}
        setProfileSubPage={setProfileSubPage}
        setIsComposeOpen={setIsComposeOpen}
        setIsCreateGroupOpen={setIsCreateGroupOpen}
        isScrolled={isScrolled}
      />

      <main
        className="flex-1 overflow-hidden min-h-0 relative"
        onScrollCapture={(e) =>
          setIsScrolled((e.target as HTMLElement).scrollTop > 4)
        }
      >
        <div ref={tabPaneRef} key={activeTab} className="h-full">
          {activeTab === 'chats' && (
            <MobileChatsTab
              handleTouchStart={handleTouchStart}
              handleTouchMove={handleTouchMove}
              handleTouchEnd={handleTouchEnd}
              onStartChat={() => setIsComposeOpen(true)}
            />
          )}

          {activeTab === 'groups' && (
            <MobileGroupsTab
              setIsCreateGroupOpen={setIsCreateGroupOpen}
              setIsInviteMembersOpen={setIsInviteMembersOpen}
              setIsGroupSettingsOpen={setIsGroupSettingsOpen}
              setIsCreateSectionOpen={setIsCreateSectionOpen}
              setIsCreateChannelOpen={setIsCreateChannelOpen}
              setCreateChannelSectionId={setCreateChannelSectionId}
              setSectionToEdit={setSectionToEdit}
              onEditChannel={onEditChannel}
              setLocalConfirmModal={setLocalConfirmModal}
            />
          )}

          {activeTab === 'friends' && (
            <div className="native-scroll h-full flex flex-col px-3 pt-1 pb-(--tabbar-space)">
              <div className="flex-1 min-h-0">
                <FriendsDashboard
                  layout="mobile"
                  onNavigateToChat={() => {
                    setActiveTab('chats');
                  }}
                />
              </div>
            </div>
          )}

          {activeTab === 'profile' && (
            <MobileProfileTab
              ownStatus={ownStatus}
              handleLogout={handleLogout}
              profileSubPage={profileSubPage}
              setProfileSubPage={setProfileSubPage}
            />
          )}
        </div>
      </main>

      {/* Glass voice bar and tab bar float over the content */}
      <div className="absolute inset-x-0 bottom-0 z-40 flex flex-col pointer-events-none *:pointer-events-auto">
        <MobileVoiceOverlay />
        <MobileFooter
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          setSelectedGroupId={setSelectedGroupId}
          ownStatus={ownStatus}
        />
      </div>

      {/* Long-press actions */}
      {contextMenu && sheetActions.length > 0 && (
        <MobileActionSheet
          title={sheetTitle}
          actions={sheetActions}
          onClose={() => setContextMenu(null)}
        />
      )}

      {/* ── MOBILE LOCAL CONFIRMATION MODAL ── */}
      {localConfirmModal && (
        <ConfirmationModal
          isOpen={true}
          title={localConfirmModal.title}
          message={localConfirmModal.message}
          confirmLabel="Confirm"
          cancelLabel="Cancel"
          onConfirm={localConfirmModal.onConfirm}
          onCancel={() => setLocalConfirmModal(null)}
          type="danger"
        />
      )}

      {/* ── QUIT APP CONFIRMATION MODAL ── */}
      {isQuitModalOpen && (
        <ConfirmationModal
          isOpen={true}
          title="Quit App"
          message="Are you sure you want to quit the app?"
          confirmLabel="Yes"
          cancelLabel="No"
          onConfirm={handleQuitApp}
          onCancel={() => setIsQuitModalOpen(false)}
          type="danger"
        />
      )}
    </div>
  );
};
