'use client';

import React, { useState } from 'react';

import { Avatar } from '@/components/Avatar';
import { showToast } from '@/utils/toast';
import type { FriendsDirectory } from '@/features/friends/hooks/useFriendsDirectory';
import {
  avatarOf,
  handleOf,
  initialOf,
  PRESENCE_LABEL,
  presenceColor,
  primaryName,
} from '@/features/friends/utils/friendIdentity';
import { FriendsGlyph } from './FriendsGlyph';
import { PillButton } from './FriendsParts';

/**
 * Desktop right column: the selected friend's profile, or an overview of
 * who is online and what is waiting when nobody is selected.
 */
export function FriendSidePanel({
  directory,
}: {
  directory: FriendsDirectory;
}): React.JSX.Element {
  const { selected } = directory;
  return (
    <aside className="hidden xl:flex w-80 shrink-0 flex-col overflow-y-auto border-l border-(--glass-border) p-5">
      {selected ? (
        <FriendProfile key={selected.id} directory={directory} />
      ) : (
        <FriendsOverview directory={directory} />
      )}
    </aside>
  );
}

function FriendProfile({
  directory,
}: {
  directory: FriendsDirectory;
}): React.JSX.Element | null {
  const {
    selected: friend,
    statusOf,
    startChat,
    askRemove,
    select,
  } = directory;
  const [copied, setCopied] = useState(false);
  if (!friend) {
    return null;
  }
  const status = statusOf(friend.id);
  const handle = handleOf(friend);

  const copyEmail = async () => {
    try {
      await navigator.clipboard.writeText(friend.email);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast.error('Could not copy the email');
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="friends-card relative rounded-3xl px-5 pt-7 pb-5 flex flex-col items-center text-center">
        <button
          type="button"
          onClick={() => select(null)}
          aria-label="Close profile"
          className="friends-icon-btn absolute top-3 right-3 grid place-items-center w-8 h-8 rounded-[10px] border-0 text-theme-muted hover:text-theme-primary cursor-pointer"
        >
          <FriendsGlyph name="close" className="w-3.5 h-3.5" />
        </button>
        <span className="hero-avatar">
          <Avatar
            letter={initialOf(friend)}
            url={avatarOf(friend)}
            status={status}
            size="lg"
          />
        </span>
        <h3 className="m-0 mt-4 w-full truncate text-[17px] font-bold tracking-tight text-theme-primary">
          {primaryName(friend)}
        </h3>
        {handle && (
          <p className="m-0 mt-0.5 text-[13px] text-theme-muted">{handle}</p>
        )}
        <span className="friends-chip mt-3 inline-flex items-center gap-1.5 h-7 px-3 rounded-full text-[12px] font-semibold text-theme-secondary">
          <span
            className="w-2 h-2 rounded-full"
            style={{ background: presenceColor(status) }}
          />
          {PRESENCE_LABEL[status]}
        </span>
        <div className="mt-5 w-full">
          <PillButton layout="desktop" onClick={() => startChat(friend)}>
            <FriendsGlyph name="message" className="w-3.5 h-3.5" />
            Message
          </PillButton>
        </div>
      </div>

      <div className="friends-card rounded-2xl p-1.5">
        <div className="flex items-center gap-3 px-2.5 py-2">
          <span className="friends-icon-btn grid place-items-center w-8 h-8 rounded-[10px] text-theme-muted">
            <FriendsGlyph name="mail" className="w-4 h-4" />
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.08em] text-theme-muted">
              Email
            </span>
            <span className="block truncate text-[13px] text-theme-primary select-all">
              {friend.email}
            </span>
          </span>
          <button
            type="button"
            onClick={copyEmail}
            aria-label={copied ? 'Copied' : 'Copy email'}
            title={copied ? 'Copied' : 'Copy email'}
            className={`grid place-items-center w-8 h-8 rounded-[10px] border-0 bg-transparent cursor-pointer transition-colors ${
              copied
                ? 'text-emerald-500'
                : 'text-theme-muted hover:text-theme-primary'
            }`}
          >
            <FriendsGlyph
              name={copied ? 'check' : 'copy'}
              className="w-4 h-4"
            />
          </button>
        </div>
      </div>

      <button
        type="button"
        onClick={() => askRemove(friend)}
        className="self-center inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] border-0 bg-transparent text-[12.5px] font-semibold text-theme-muted hover:text-(--danger) hover:bg-(--danger-bg) cursor-pointer transition-colors"
      >
        <FriendsGlyph name="userMinus" className="w-3.5 h-3.5" />
        Remove friend
      </button>
    </div>
  );
}

function FriendsOverview({
  directory,
}: {
  directory: FriendsDirectory;
}): React.JSX.Element {
  const { friends, onlineFriends, incoming, outgoing, setTab } = directory;
  const share = friends.length ? onlineFriends.length / friends.length : 0;

  return (
    <div className="flex flex-col gap-4">
      <h3 className="m-0 px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-theme-muted">
        Overview
      </h3>

      <div className="friends-card rounded-3xl p-5">
        <p className="m-0 text-[32px] leading-none font-bold tracking-tight text-theme-primary">
          {onlineFriends.length}
          <span className="ml-1.5 text-[15px] font-semibold text-theme-muted">
            / {friends.length}
          </span>
        </p>
        <p className="m-0 mt-2 text-[13px] text-theme-muted">
          {friends.length === 1 ? 'friend' : 'friends'} online right now
        </p>
        <div className="mt-4 h-1.5 rounded-full bg-theme-input overflow-hidden">
          <div
            className="h-full rounded-full"
            style={{
              width: `${Math.round(share * 100)}%`,
              background: presenceColor('online'),
            }}
          />
        </div>
      </div>

      <button
        type="button"
        onClick={() => setTab('requests')}
        className="friends-card friends-card-link rounded-2xl p-4 flex items-center gap-3 text-left border-0 cursor-pointer"
      >
        <span className="grid place-items-center w-10 h-10 rounded-xl bg-(--accent-primary)/15 text-(--accent-primary)">
          <FriendsGlyph name="inbox" className="w-4.5 h-4.5" />
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-[14px] font-semibold text-theme-primary">
            {incoming.length
              ? `${incoming.length} request${incoming.length === 1 ? '' : 's'} waiting`
              : 'No requests waiting'}
          </span>
          <span className="block text-[12px] text-theme-muted">
            {outgoing.length} sent, still pending
          </span>
        </span>
        {incoming.length > 0 && (
          <span className="min-w-5 h-5 px-1.5 rounded-full bg-(--danger) text-white text-[11px] font-bold leading-5 text-center">
            {incoming.length}
          </span>
        )}
      </button>

      <p className="m-0 px-1 text-[12.5px] text-theme-muted leading-relaxed">
        Select a friend to see their profile.
      </p>
    </div>
  );
}
