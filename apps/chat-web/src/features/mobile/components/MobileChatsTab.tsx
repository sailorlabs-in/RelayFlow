import React, { useRef, useState } from 'react';
import { useAppDispatch, useAppSelector } from '@/store';
import { Avatar } from '@/components/Avatar';
import { gsap, useMotion } from '@/components/motion/gsap';
import { formatMessageTimestamp } from '@/utils/date';
import { setActiveConversation } from '@/store/slices/chatSlice';
import { setActiveChannel, setActiveGroup } from '@/store/slices/groupsSlice';

import { formatLastMessagePreview } from '@/utils/chat';

interface MobileChatsTabProps {
  handleTouchStart: (
    type: 'chat' | 'group',
    id: string,
    e: React.TouchEvent,
  ) => void;
  handleTouchMove: (e: React.TouchEvent) => void;
  handleTouchEnd: (e: React.TouchEvent) => void;
  onStartChat: () => void;
}

const getLatestActivityTime = (
  convo: any,
  messages: Record<string, any[]>,
): number => {
  const convoMsgs = messages[convo.id] || [];
  const lastMsg = convoMsgs[convoMsgs.length - 1] ?? convo.lastMessage;
  if (lastMsg && lastMsg.createdAt) {
    return new Date(lastMsg.createdAt).getTime();
  }
  if (convo.updatedAt) {
    return new Date(convo.updatedAt).getTime();
  }
  if (convo.createdAt) {
    return new Date(convo.createdAt).getTime();
  }
  return 0;
};

export const MobileChatsTab = ({
  handleTouchStart,
  handleTouchMove,
  handleTouchEnd,
  onStartChat,
}: MobileChatsTabProps): React.JSX.Element => {
  const [query, setQuery] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const dispatch = useAppDispatch();
  const { user, timeFormat } = useAppSelector((s) => s.auth);
  const {
    conversations,
    messages,
    typingUsers,
    onlineUsers,
    userProfiles,
    convoRecipients,
  } = useAppSelector((s) => s.chat);

  const sortedConversations = React.useMemo(() => {
    return [...conversations].sort((a, b) => {
      return (
        getLatestActivityTime(b, messages) - getLatestActivityTime(a, messages)
      );
    });
  }, [conversations, messages]);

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

  // Rows cascade in once, the first time the list has content.
  const hasRows = sortedConversations.length > 0;
  useMotion(
    (list) => {
      if (!hasRows) {
        return;
      }
      gsap.from(list.querySelectorAll('.chat-row'), {
        y: 18,
        opacity: 0,
        duration: 0.45,
        stagger: 0.035,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });
    },
    { scope: listRef, dependencies: [hasRows] },
  );

  if (!user) {
    return <React.Fragment />;
  }

  const needle = query.trim().toLowerCase();
  const visibleConversations = needle
    ? sortedConversations.filter((convo) =>
        getConversationDetails(convo).name.toLowerCase().includes(needle),
      )
    : sortedConversations;

  return (
    <div ref={listRef} className="native-scroll h-full pb-(--tabbar-space)">
      {/* Search */}
      <div className="px-3 pt-1 pb-3">
        <label className="liquid-glass flex items-center gap-2 h-11 px-4 rounded-full text-theme-muted shadow-none!">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            className="w-4.5 h-4.5 shrink-0"
          >
            <circle cx="11" cy="11" r="7.5" />
            <line x1="21" y1="21" x2="16.5" y2="16.5" />
          </svg>
          <input
            type="search"
            enterKeyHint="search"
            autoCapitalize="none"
            autoCorrect="off"
            placeholder="Search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="flex-1 min-w-0 h-full bg-transparent border-none outline-none text-theme-primary placeholder:text-theme-muted"
          />
        </label>
      </div>

      {sortedConversations.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-10 pt-20 text-center">
          <div className="liquid-glass w-18 h-18 rounded-full text-(--accent-primary) flex items-center justify-center mb-4">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="w-8 h-8"
            >
              <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z" />
            </svg>
          </div>
          <p className="text-[17px] font-semibold text-theme-primary">
            No chats yet
          </p>
          <p className="mt-1 text-[14px] text-theme-muted">
            Messages you send and receive show up here.
          </p>
          <button
            type="button"
            onClick={onStartChat}
            className="mt-5 h-11 px-6 rounded-full border-0 btn-send text-white text-[15px] font-semibold active:scale-95 transition-transform duration-100"
          >
            Start a chat
          </button>
        </div>
      ) : visibleConversations.length === 0 ? (
        <p className="px-4 pt-10 text-center text-[14px] text-theme-muted">
          No chats match “{query.trim()}”.
        </p>
      ) : (
        <ul className="liquid-glass mx-3 rounded-[26px] overflow-hidden flex flex-col">
          {visibleConversations.map((convo, index) => {
            const details = getConversationDetails(convo);
            const recipientStatus = details.id
              ? onlineUsers[details.id] || 'offline'
              : 'offline';
            const convoMsgs = messages[convo.id] || [];
            const lastMsg =
              convoMsgs[convoMsgs.length - 1] ?? convo.lastMessage;
            const isTyping = typingUsers[convo.id]
              ? Object.entries(typingUsers[convo.id]).some(
                  ([uid, t]) => uid !== user.id && t,
                )
              : false;
            const hasUnread =
              lastMsg && lastMsg.senderId !== user.id && !lastMsg.isRead;
            const unreadCount = hasUnread
              ? Math.max(
                  1,
                  convoMsgs.filter((m) => m.senderId !== user.id && !m.isRead)
                    .length,
                )
              : 0;

            return (
              <li key={convo.id} className="chat-row">
                <button
                  type="button"
                  onClick={() => {
                    // Clear any group/channel state before opening DM
                    dispatch(setActiveChannel(null));
                    dispatch(setActiveGroup(null));
                    dispatch(setActiveConversation(convo.id));
                  }}
                  onTouchStart={(e) => handleTouchStart('chat', convo.id, e)}
                  onTouchMove={handleTouchMove}
                  onTouchEnd={handleTouchEnd}
                  onContextMenu={(e) => e.preventDefault()}
                  className="w-full flex items-center gap-3 pl-3 bg-transparent border-0 text-left active:bg-white/8 transition-colors duration-100"
                >
                  <span className="list-avatar py-2.5">
                    <Avatar
                      letter={details.letter}
                      url={details.avatarThumbnailUrl || details.avatarUrl}
                      status={recipientStatus}
                      size="lg"
                    />
                  </span>

                  <span
                    className={`flex-1 min-w-0 self-stretch flex flex-col justify-center pr-4 ${
                      index < visibleConversations.length - 1
                        ? 'border-b border-(--border-muted)'
                        : ''
                    }`}
                  >
                    <span className="flex items-baseline justify-between gap-2">
                      <span
                        className={`text-[16px] truncate text-theme-primary ${
                          hasUnread ? 'font-bold' : 'font-semibold'
                        }`}
                      >
                        {details.name}
                      </span>
                      {lastMsg && (
                        <span
                          className={`text-[12.5px] shrink-0 ${
                            hasUnread
                              ? 'text-(--accent-primary) font-semibold'
                              : 'text-theme-muted'
                          }`}
                        >
                          {formatMessageTimestamp(
                            lastMsg.createdAt,
                            timeFormat,
                          )}
                        </span>
                      )}
                    </span>

                    <span className="flex items-center justify-between gap-2 mt-0.5">
                      {isTyping ? (
                        <span className="text-[14px] font-medium text-(--accent-primary) flex items-center gap-1">
                          typing
                          <span
                            className="typing-dot"
                            style={{ animationDelay: '0s' }}
                          />
                          <span
                            className="typing-dot"
                            style={{ animationDelay: '0.15s' }}
                          />
                        </span>
                      ) : (
                        <span
                          className={`text-[14px] truncate ${
                            hasUnread
                              ? 'text-theme-primary font-medium'
                              : 'text-theme-muted'
                          }`}
                        >
                          {formatLastMessagePreview(lastMsg, user.id)}
                        </span>
                      )}
                      {unreadCount > 0 && (
                        <span className="shrink-0 min-w-5 h-5 px-1.5 rounded-full bg-(--accent-primary) text-white text-[11.5px] font-bold leading-5 text-center">
                          {unreadCount > 99 ? '99+' : unreadCount}
                        </span>
                      )}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
