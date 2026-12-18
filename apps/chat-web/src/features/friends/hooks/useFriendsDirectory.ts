'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useAppDispatch, useAppSelector } from '@/store';
import type { User } from '@/store/slices/authSlice';
import {
  acceptFriendRequest,
  clearSearchResults,
  createConversation,
  declineFriendRequest,
  fetchFriends,
  fetchPendingRequests,
  fetchUserProfile,
  removeFriend,
  searchFriendUsers,
  sendFriendRequest,
} from '@/store/slices/chatSlice';
import { showToast } from '@/utils/toast';
import type {
  FriendPerson,
  Presence,
} from '@/features/friends/utils/friendIdentity';
import {
  byPresenceThenName,
  matchesQuery,
  primaryName,
  toPresence,
} from '@/features/friends/utils/friendIdentity';

export type FriendsTab = 'online' | 'all' | 'requests' | 'add';

export interface FriendRequest {
  id: string;
  requesterId?: string;
  addresseeId?: string;
  requester?: FriendPerson & { id?: string };
  addressee?: FriendPerson & { id?: string };
}

/** How the signed-in user relates to someone found in Add friend. */
export type Relation =
  | { kind: 'self' }
  | { kind: 'friend' }
  | { kind: 'sent' }
  | { kind: 'incoming'; requestId: string }
  | { kind: 'none' };

const MIN_SEARCH_CHARS = 3;

/**
 * Everything the friends screens need: lists, presence, the local filter, the
 * Add friend search and the actions. Desktop and mobile layouts share it.
 */
export function useFriendsDirectory(
  onNavigateToChat?: (conversationId?: string) => void,
) {
  const dispatch = useAppDispatch();
  const user = useAppSelector((s) => s.auth.user);
  const {
    friends,
    pendingRequests,
    onlineUsers,
    friendSearchResults: searchResults,
    friendsLoaded,
    requestsLoaded,
  } = useAppSelector((s) => s.chat);

  const [tab, setTabState] = useState<FriendsTab>('online');
  const [filter, setFilter] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<User | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [sentTo, setSentTo] = useState<Record<string, boolean>>({});
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    dispatch(fetchFriends());
    dispatch(fetchPendingRequests());
  }, [dispatch]);

  useEffect(
    () => () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    },
    [],
  );

  const statusOf = useCallback(
    (id: string): Presence => toPresence(onlineUsers[id]),
    [onlineUsers],
  );

  const incoming = (pendingRequests?.incoming ?? []) as FriendRequest[];
  const outgoing = (pendingRequests?.outgoing ?? []) as FriendRequest[];

  const allFriends = useMemo(
    () => [...friends].sort(byPresenceThenName(statusOf)),
    [friends, statusOf],
  );
  const onlineFriends = useMemo(
    () => allFriends.filter((f) => statusOf(f.id) !== 'offline'),
    [allFriends, statusOf],
  );

  const needle = filter.trim().toLowerCase();
  const visible = {
    online: onlineFriends.filter((f) => matchesQuery(f, needle)),
    all: allFriends.filter((f) => matchesQuery(f, needle)),
    incoming: incoming.filter((r) => matchesQuery(r.requester ?? {}, needle)),
    outgoing: outgoing.filter((r) => matchesQuery(r.addressee ?? {}, needle)),
  };

  const resetSearch = useCallback(() => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }
    setSearchQuery('');
    setSearchError(null);
    setHasSearched(false);
    setSearchLoading(false);
    dispatch(clearSearchResults());
  }, [dispatch]);

  const setTab = useCallback(
    (next: FriendsTab) => {
      setTabState(next);
      setFilter('');
      resetSearch();
    },
    [resetSearch],
  );

  const runSearch = useCallback(
    async (query: string) => {
      const trimmed = query.trim();
      if (trimmed.length < MIN_SEARCH_CHARS) {
        dispatch(clearSearchResults());
        setSearchError(null);
        setHasSearched(false);
        setSearchLoading(false);
        return;
      }
      setSearchLoading(true);
      setSearchError(null);
      try {
        await dispatch(searchFriendUsers(trimmed)).unwrap();
      } catch (err: unknown) {
        setSearchError(
          typeof err === 'string'
            ? err
            : 'No users found matching your search.',
        );
      } finally {
        setHasSearched(true);
        setSearchLoading(false);
      }
    },
    [dispatch],
  );

  const changeSearch = (value: string) => {
    setSearchQuery(value);
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }
    debounceRef.current = setTimeout(() => runSearch(value), 400);
  };

  const relationOf = (target: User): Relation => {
    if (target.id === user?.id) {
      return { kind: 'self' };
    }
    if (friends.some((f) => f.id === target.id)) {
      return { kind: 'friend' };
    }
    const incomingReq = incoming.find(
      (r) => r.requesterId === target.id || r.requester?.id === target.id,
    );
    if (incomingReq) {
      return { kind: 'incoming', requestId: incomingReq.id };
    }
    if (
      sentTo[target.id] ||
      outgoing.some(
        (r) => r.addresseeId === target.id || r.addressee?.id === target.id,
      )
    ) {
      return { kind: 'sent' };
    }
    return { kind: 'none' };
  };

  const sendRequest = async (target: User) => {
    try {
      await dispatch(
        sendFriendRequest(target.username || target.email),
      ).unwrap();
      setSentTo((prev) => ({ ...prev, [target.id]: true }));
      showToast.success(`Friend request sent to ${primaryName(target)}`);
      dispatch(fetchPendingRequests());
    } catch (err: unknown) {
      showToast.error(
        typeof err === 'string' ? err : 'Failed to send friend request.',
      );
    }
  };

  const accept = async (requestId: string, name: string) => {
    try {
      await dispatch(acceptFriendRequest(requestId)).unwrap();
      showToast.success(`You and ${name} are now friends`);
      dispatch(fetchFriends());
      dispatch(fetchPendingRequests());
    } catch (err: unknown) {
      showToast.error(
        typeof err === 'string' ? err : 'Failed to accept request.',
      );
    }
  };

  /** Declines an incoming request or cancels a sent one. */
  const decline = async (
    requestId: string,
    outcome: 'declined' | 'cancelled',
  ) => {
    try {
      await dispatch(declineFriendRequest(requestId)).unwrap();
      showToast.success(`Friend request ${outcome}`);
      dispatch(fetchPendingRequests());
    } catch (err: unknown) {
      showToast.error(
        typeof err === 'string' ? err : 'Failed to update request.',
      );
    }
  };

  const confirmRemove = async () => {
    if (!removeTarget) {
      return;
    }
    const target = removeTarget;
    try {
      await dispatch(removeFriend(target.id)).unwrap();
      showToast.success(`${primaryName(target)} removed from friends`);
      if (selectedId === target.id) {
        setSelectedId(null);
      }
      dispatch(fetchFriends());
    } catch (err: unknown) {
      showToast.error(
        typeof err === 'string' ? err : 'Failed to remove friend.',
      );
    } finally {
      setRemoveTarget(null);
    }
  };

  const startChat = async (friend: User) => {
    if (!user) {
      return;
    }
    const action = await dispatch(
      createConversation({ userIds: [user.id, friend.id], recipient: friend }),
    );
    if (createConversation.fulfilled.match(action)) {
      dispatch(fetchUserProfile(friend.id));
      onNavigateToChat?.(action.payload.conversation.id);
    } else {
      showToast.error('Failed to start conversation.');
    }
  };

  return {
    user,
    friendsLoaded,
    requestsLoaded,
    friends: allFriends,
    onlineFriends,
    incoming,
    outgoing,
    statusOf,
    visible,
    tab,
    setTab,
    filter,
    setFilter,
    selected: allFriends.find((f) => f.id === selectedId) ?? null,
    select: setSelectedId,
    search: {
      query: searchQuery,
      change: changeSearch,
      clear: resetSearch,
      loading: searchLoading,
      error: searchError,
      hasSearched,
      results: searchResults ?? [],
      minChars: MIN_SEARCH_CHARS,
    },
    relationOf,
    sendRequest,
    accept,
    decline,
    startChat,
    removeTarget,
    askRemove: setRemoveTarget,
    cancelRemove: () => setRemoveTarget(null),
    confirmRemove,
  };
}

export type FriendsDirectory = ReturnType<typeof useFriendsDirectory>;
