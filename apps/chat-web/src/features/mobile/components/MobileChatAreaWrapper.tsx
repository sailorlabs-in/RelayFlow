import React, { useMemo, useRef } from 'react';
import { useAppDispatch, useAppSelector } from '@/store';
import { Avatar } from '@/components/Avatar';
import { ChatArea } from '@/features/chat/components/ChatArea';
import { MobileAmbient } from './MobileAmbient';
import { PRESENCE_STATUS_DETAILS } from '@chat-app/shared-constants';
import {
  setActiveConversation,
  deleteConversation,
  startOutgoingCall,
} from '@/store/slices/chatSlice';
import { setActiveChannel } from '@/store/slices/groupsSlice';
import { socketManager } from '@/store/socketManager';
import { showToast } from '@/utils/toast';
import {
  gsap,
  prefersReducedMotion,
  useMotion,
} from '@/components/motion/gsap';
import { useGhostExit } from '@/components/motion/ghost';

interface MobileChatAreaWrapperProps {
  setIsComposeOpen: (open: boolean) => void;
  isMembersListOpen: boolean;
  setIsMembersListOpen: (open: boolean) => void;
  setLocalConfirmModal: (
    modal: { title: string; message: string; onConfirm: () => void } | null,
  ) => void;
}

export const MobileChatAreaWrapper = ({
  setIsComposeOpen,
  isMembersListOpen,
  setIsMembersListOpen,
  setLocalConfirmModal,
}: MobileChatAreaWrapperProps): React.JSX.Element => {
  const dispatch = useAppDispatch();
  const { user } = useAppSelector((s) => s.auth);
  const {
    conversations,
    activeConversationId,
    messages,
    onlineUsers,
    userProfiles,
    convoRecipients,
  } = useAppSelector((s) => s.chat);

  const { groups: rawGroups, activeChannelId } = useAppSelector(
    (s) => s.groups,
  );
  const groups = Array.isArray(rawGroups) ? rawGroups : [];

  const activeGroup = useMemo(() => {
    if (activeChannelId) {
      return (
        groups.find((g) => g.channels.some((c) => c.id === activeChannelId)) ||
        null
      );
    }
    return null;
  }, [groups, activeChannelId]);

  const showChannelChat = !!activeChannelId;
  const effectiveActiveConversationId = showChannelChat
    ? activeChannelId || activeConversationId
    : activeConversationId;
  const isChannelModeEffective = showChannelChat;

  const handleMobileBack = () => {
    dispatch(setActiveConversation(null));
    dispatch(setActiveChannel(null));
  };

  const getConversationDetails = (convo: any) => {
    if (convo.name) {
      return { name: convo.name, letter: convo.name[0].toUpperCase() };
    }

    let recipientId = convoRecipients[convo.id];
    if (!recipientId) {
      const roomMsgs = messages[convo.id] || [];
      const recipientMsg = roomMsgs.find((m) => m.senderId !== user?.id);
      if (recipientMsg) {
        recipientId = recipientMsg.senderId;
      }
    }

    if (recipientId && userProfiles[recipientId]) {
      const r = userProfiles[recipientId];
      return {
        name: r.username ? r.username : r.displayName || r.email.split('@')[0],
        letter: (r.username || r.displayName || r.email)[0].toUpperCase(),
        email: r.email,
        id: r.id,
        avatarUrl: r.avatarUrl,
        avatarThumbnailUrl: r.avatarThumbnailUrl,
      };
    }

    return {
      name: 'Direct Message',
      letter: 'D',
      email: '',
      id: null,
      avatarUrl: undefined,
      avatarThumbnailUrl: undefined,
    };
  };

  // Resolve header details
  let headerName = '';
  let headerLetter = '';
  let headerAvatarUrl: string | undefined;
  let headerSubtitle: React.ReactNode = null;
  let otherUserId = '';

  if (isChannelModeEffective && activeGroup) {
    const chan = activeGroup.channels.find((c) => c.id === activeChannelId);
    headerName = chan?.name || '';
    headerSubtitle = (
      <span className="text-[12.5px] text-theme-muted">{activeGroup.name}</span>
    );
  } else if (!isChannelModeEffective && activeConversationId) {
    const convo = conversations.find((c) => c.id === activeConversationId);
    if (convo) {
      const det = getConversationDetails(convo);
      headerName = det.name;
      headerLetter = det.letter;
      headerAvatarUrl = det.avatarThumbnailUrl || det.avatarUrl;
      otherUserId = det.id || '';
      const recipStatus = det.id ? onlineUsers[det.id] || 'offline' : 'offline';
      const presenceInfo = PRESENCE_STATUS_DETAILS.find(
        (p) => p.id === recipStatus,
      );
      headerSubtitle = (
        <span
          className="text-[12.5px] font-medium"
          style={{ color: presenceInfo?.color || 'var(--text-muted)' }}
        >
          {presenceInfo?.name || 'Offline'}
        </span>
      );
    }
  }

  const handleStartCall = () => {
    if (!activeConversationId || !otherUserId) {
      return;
    }
    dispatch(
      startOutgoingCall({
        conversationId: activeConversationId,
        targetUserId: otherUserId,
        callerName:
          user?.displayName ||
          user?.username ||
          user?.email?.split('@')[0] ||
          'User',
      }),
    );
    socketManager.startDmCall(otherUserId, activeConversationId);
  };

  const handleDeleteConversation = () => {
    if (!activeConversationId) {
      return;
    }
    setLocalConfirmModal({
      title: 'Delete Chat',
      message:
        'Are you sure you want to delete this conversation and all messages for both participants?',
      onConfirm: async () => {
        try {
          await dispatch(deleteConversation(activeConversationId)).unwrap();
          showToast.success('Conversation deleted.');
          handleMobileBack();
        } catch {
          showToast.error('Failed to delete conversation.');
        } finally {
          setLocalConfirmModal(null);
        }
      },
    });
  };

  // Push transition: the chat slides in over the list like a native screen.
  // `data-motion-moving` drops the glass blur until it settles (global.css).
  const screenRef = useRef<HTMLDivElement>(null);
  useMotion(
    (screen) => {
      screen.dataset.motionMoving = '1';
      gsap.from(screen, {
        xPercent: 100,
        duration: 0.32,
        ease: 'power3.out',
        force3D: true,
        clearProps: 'transform',
        onComplete: () => delete screen.dataset.motionMoving,
      });
      return () => delete screen.dataset.motionMoving;
    },
    { scope: screenRef },
  );

  // Pop transition: however the chat closes (back button, Android back,
  // deleting it), a copy of the screen slides off to the right.
  const exitHandled = useGhostExit(screenRef, (ghost, tl) => {
    ghost.dataset.motionMoving = '1';
    tl.to(ghost, {
      xPercent: 100,
      duration: 0.28,
      ease: 'power3.out',
      force3D: true,
    });
  });

  // Edge swipe: drag from the left edge to go back, as on iOS.
  const swipe = useRef<{ startX: number; startT: number; dx: number } | null>(
    null,
  );
  const onEdgeDown = (e: React.PointerEvent) => {
    swipe.current = { startX: e.clientX, startT: performance.now(), dx: 0 };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (screenRef.current) {
      screenRef.current.dataset.motionMoving = '1';
    }
  };
  const onEdgeMove = (e: React.PointerEvent) => {
    if (!swipe.current || !screenRef.current) {
      return;
    }
    swipe.current.dx = Math.max(0, e.clientX - swipe.current.startX);
    gsap.set(screenRef.current, { x: swipe.current.dx });
  };
  const onEdgeUp = () => {
    const state = swipe.current;
    const screen = screenRef.current;
    swipe.current = null;
    if (!state || !screen) {
      return;
    }
    const velocity = state.dx / Math.max(performance.now() - state.startT, 1);
    if (state.dx > window.innerWidth * 0.33 || velocity > 0.5) {
      if (prefersReducedMotion()) {
        handleMobileBack();
        return;
      }
      gsap.to(screen, {
        x: window.innerWidth,
        duration: 0.25,
        ease: 'power2.in',
        onComplete: () => {
          exitHandled.current = true;
          handleMobileBack();
        },
      });
      return;
    }
    gsap.to(screen, {
      x: 0,
      duration: 0.3,
      ease: 'power3.out',
      clearProps: 'transform',
      onComplete: () => delete screen.dataset.motionMoving,
    });
  };

  return (
    <div
      ref={screenRef}
      className="mobile-chat relative isolate flex flex-col h-dvh w-full bg-theme-primary overflow-hidden shadow-[-12px_0_32px_rgba(0,0,0,0.25)]"
      style={
        {
          // Room the floating header takes; the feed scrolls under it.
          '--mobile-chat-top': 'calc(env(safe-area-inset-top, 0px) + 72px)',
        } as React.CSSProperties
      }
    >
      <MobileAmbient />
      {/* Left-edge strip that starts the swipe-back gesture */}
      <div
        aria-hidden
        className="absolute left-0 top-0 bottom-0 w-4 z-40 touch-none"
        onPointerDown={onEdgeDown}
        onPointerMove={onEdgeMove}
        onPointerUp={onEdgeUp}
        onPointerCancel={onEdgeUp}
      />

      {/* Status-bar scrim: messages scrolling up fade out under the clock */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[calc(env(safe-area-inset-top,0px)+20px)] bg-linear-to-b from-(--bg-primary) to-transparent"
      />

      {/* Navigation bar: a floating glass capsule over the feed */}
      <header className="absolute inset-x-2.5 top-[calc(env(safe-area-inset-top,0px)+6px)] z-30">
        <div className="liquid-glass-strong h-15 rounded-[30px] pl-1.5 pr-1.5 flex items-center gap-1">
          <button
            type="button"
            onClick={handleMobileBack}
            className="mobile-nav-back"
            aria-label="Back"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="w-6 h-6"
            >
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>

          {isChannelModeEffective ? (
            <div className="flex items-center gap-2.5 flex-1 min-w-0">
              <div className="w-9 h-9 rounded-full flex items-center justify-center bg-(--accent-primary)/15 text-(--accent-primary) shrink-0">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  className="w-4.5 h-4.5"
                >
                  <line x1="4" y1="9" x2="20" y2="9" />
                  <line x1="4" y1="15" x2="20" y2="15" />
                  <line x1="10" y1="3" x2="8" y2="21" />
                  <line x1="16" y1="3" x2="14" y2="21" />
                </svg>
              </div>
              <div className="flex-1 min-w-0 leading-tight">
                <div className="text-[16px] font-semibold truncate text-theme-primary">
                  {headerName}
                </div>
                <div className="truncate">{headerSubtitle}</div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 flex-1 min-w-0">
              <Avatar letter={headerLetter} url={headerAvatarUrl} size="md" />
              <div className="flex-1 min-w-0 leading-tight">
                <div className="text-[16px] font-semibold truncate text-theme-primary">
                  {headerName}
                </div>
                <div className="truncate">{headerSubtitle}</div>
              </div>
            </div>
          )}

          {isChannelModeEffective ? (
            <button
              type="button"
              onClick={() => setIsMembersListOpen(!isMembersListOpen)}
              className={`mobile-nav-action ${
                isMembersListOpen ? 'bg-(--accent-primary)/12' : ''
              }`}
              aria-label="Members"
              aria-pressed={isMembersListOpen}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="w-5.5 h-5.5"
              >
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={handleStartCall}
                className="mobile-nav-action"
                aria-label="Start call"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="w-5.5 h-5.5"
                >
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                </svg>
              </button>
              <button
                type="button"
                onClick={handleDeleteConversation}
                className="mobile-nav-action text-(--danger)!"
                aria-label="Delete conversation"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="w-5.5 h-5.5"
                >
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                </svg>
              </button>
            </>
          )}
        </div>
      </header>

      {/* Chat fills the rest, edge to edge, clear of the home indicator */}
      <div className="flex-1 min-h-0 flex flex-col pb-[env(safe-area-inset-bottom)]">
        <ChatArea
          activeConversationId={effectiveActiveConversationId}
          setIsComposeOpen={setIsComposeOpen}
          isChannelMode={isChannelModeEffective}
          activeChannelName={
            isChannelModeEffective && activeGroup
              ? activeGroup.channels.find((c) => c.id === activeChannelId)
                  ?.name || null
              : null
          }
          isMembersListOpen={isMembersListOpen}
          onToggleMembersList={() => setIsMembersListOpen(!isMembersListOpen)}
          onMenuClick={handleMobileBack}
          isMobileView={true}
        />
      </div>
    </div>
  );
};
