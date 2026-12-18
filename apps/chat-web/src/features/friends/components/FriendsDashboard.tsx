'use client';

import React from 'react';

import { SkeletonRows } from '@/components/loaders/Skeleton';
import { ConfirmationModal } from '@/components/ConfirmationModal';
import type { FriendsDirectory } from '@/features/friends/hooks/useFriendsDirectory';
import { useFriendsDirectory } from '@/features/friends/hooks/useFriendsDirectory';
import { primaryName } from '@/features/friends/utils/friendIdentity';
import { AddFriendView } from './AddFriendView';
import { FriendSidePanel } from './FriendSidePanel';
import { FriendsGlyph } from './FriendsGlyph';
import type { FriendsLayout, TabItem } from './FriendsParts';
import {
  EmptyState,
  FilterField,
  FriendRow,
  FriendsTabs,
  ListGroup,
  PersonRow,
  PillButton,
  SectionLabel,
} from './FriendsParts';

interface FriendsDashboardProps {
  /** Desktop: the glass panel in the chat slot. Mobile: the Friends tab. */
  layout?: FriendsLayout;
  onMenuClick?: () => void;
  onNavigateToChat?: (conversationId?: string) => void;
}

/**
 * Friends: who is online, everyone, requests waiting either way, and finding
 * new people. Data and actions live in useFriendsDirectory; this file only
 * lays them out for desktop or mobile.
 */
export function FriendsDashboard({
  layout = 'desktop',
  onMenuClick,
  onNavigateToChat,
}: FriendsDashboardProps): React.JSX.Element {
  const directory = useFriendsDirectory(onNavigateToChat);
  const { user, removeTarget } = directory;

  if (!user) {
    return <div className="flex-1" />;
  }

  const confirm = removeTarget && (
    <ConfirmationModal
      isOpen
      title="Remove friend"
      message={`Remove ${primaryName(removeTarget)} from your friends? You can still find them again later.`}
      confirmLabel="Remove"
      type="danger"
      onConfirm={directory.confirmRemove}
      onCancel={directory.cancelRemove}
    />
  );

  return layout === 'mobile' ? (
    <MobileFriends directory={directory}>{confirm}</MobileFriends>
  ) : (
    <DesktopFriends directory={directory} onMenuClick={onMenuClick}>
      {confirm}
    </DesktopFriends>
  );
}

function tabItems(d: FriendsDirectory, withAdd: boolean): TabItem[] {
  const items: TabItem[] = [
    { id: 'online', label: 'Online', count: d.onlineFriends.length },
    { id: 'all', label: 'All', count: d.friends.length },
    {
      id: 'requests',
      label: 'Requests',
      count: d.incoming.length,
      alert: true,
    },
  ];
  return withAdd ? [...items, { id: 'add', label: 'Add' }] : items;
}

/* ── Desktop ──────────────────────────────────────────────────────── */

function DesktopFriends({
  directory: d,
  onMenuClick,
  children,
}: {
  directory: FriendsDirectory;
  onMenuClick?: () => void;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="glass-panel flex flex-col flex-1 min-w-0 h-full overflow-hidden">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-3.5 border-b border-(--glass-border) shrink-0">
        {onMenuClick && (
          <button
            type="button"
            onClick={onMenuClick}
            aria-label="Open navigation"
            className="md:hidden friends-icon-btn grid place-items-center w-9 h-9 rounded-[10px] border-0 text-theme-muted cursor-pointer"
          >
            <FriendsGlyph name="menu" className="w-4.5 h-4.5" />
          </button>
        )}
        <div className="flex items-center gap-3 min-w-0">
          <span className="grid place-items-center w-9 h-9 rounded-xl bg-(--accent-primary)/15 text-(--accent-primary)">
            <FriendsGlyph name="users" className="w-4.5 h-4.5" />
          </span>
          <div className="min-w-0">
            <h2 className="m-0 text-[16px] font-bold tracking-tight text-theme-primary">
              Friends
            </h2>
            <p className="m-0 text-[12px] text-theme-muted truncate">
              {d.onlineFriends.length} online · {d.friends.length} total
            </p>
          </div>
        </div>

        <div className="order-last w-full overflow-x-auto friends-tabs-scroll sm:order-none sm:w-auto sm:ml-2">
          <FriendsTabs
            items={tabItems(d, false)}
            active={d.tab}
            onChange={d.setTab}
            layout="desktop"
          />
        </div>

        <div className="ml-auto">
          {d.tab === 'add' ? (
            <PillButton
              layout="desktop"
              variant="ghost"
              onClick={() => d.setTab('online')}
            >
              Done
            </PillButton>
          ) : (
            <PillButton layout="desktop" onClick={() => d.setTab('add')}>
              <FriendsGlyph name="userPlus" className="w-3.5 h-3.5" />
              Add friend
            </PillButton>
          )}
        </div>
      </header>

      <div className="flex-1 flex min-h-0">
        <main className="flex-1 min-w-0 overflow-y-auto">
          <div className="max-w-3xl mx-auto px-4 sm:px-6 py-5">
            {d.tab === 'add' ? (
              <AddFriendView directory={d} layout="desktop" />
            ) : (
              <FriendsLists directory={d} layout="desktop" />
            )}
          </div>
        </main>
        <FriendSidePanel directory={d} />
      </div>
      {children}
    </div>
  );
}

/* ── Mobile ───────────────────────────────────────────────────────── */

function MobileFriends({
  directory: d,
  children,
}: {
  directory: FriendsDirectory;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-4 pb-4">
      <FriendsTabs
        items={tabItems(d, true)}
        active={d.tab}
        onChange={d.setTab}
        layout="mobile"
      />
      {d.tab === 'add' ? (
        <AddFriendView directory={d} layout="mobile" />
      ) : (
        <FriendsLists directory={d} layout="mobile" />
      )}
      {children}
    </div>
  );
}

/* ── Lists (Online, All, Requests) ────────────────────────────────── */

function FriendsLists({
  directory: d,
  layout,
}: {
  directory: FriendsDirectory;
  layout: FriendsLayout;
}): React.JSX.Element {
  const mobile = layout === 'mobile';
  const filtering = d.filter.trim().length > 0;
  const hasAnything =
    d.tab === 'requests'
      ? d.incoming.length + d.outgoing.length > 0
      : d.friends.length > 0;

  const friendRows = (list: typeof d.friends) => (
    <ListGroup layout={layout}>
      {list.map((friend) => (
        <FriendRow
          key={friend.id}
          friend={friend}
          status={d.statusOf(friend.id)}
          selected={d.selected?.id === friend.id}
          onSelect={() => d.select(friend.id)}
          onMessage={() => d.startChat(friend)}
          onRemove={() => d.askRemove(friend)}
          layout={layout}
        />
      ))}
    </ListGroup>
  );

  const noMatch = (
    <p
      className={`m-0 text-center text-theme-muted ${
        mobile ? 'pt-8 text-[14px]' : 'pt-10 text-[13px]'
      }`}
    >
      Nothing matches “{d.filter.trim()}”.
    </p>
  );

  const loading =
    d.tab === 'requests'
      ? !d.requestsLoaded && !hasAnything
      : !d.friendsLoaded && !hasAnything;

  let body: React.ReactNode;
  if (loading) {
    body = mobile ? (
      <div className="liquid-glass rounded-[26px] overflow-hidden py-1">
        <SkeletonRows count={6} avatar={50} />
      </div>
    ) : (
      <SkeletonRows count={6} avatar={38} />
    );
  } else if (d.tab === 'requests') {
    const { incoming, outgoing } = d.visible;
    body = !hasAnything ? (
      <EmptyState
        layout={layout}
        icon="inbox"
        title="No requests"
        body="Requests you send or receive wait here until they're answered."
      />
    ) : filtering && incoming.length + outgoing.length === 0 ? (
      noMatch
    ) : (
      <div className="flex flex-col gap-6">
        {incoming.length > 0 && (
          <div>
            <SectionLabel layout={layout} count={incoming.length}>
              Received
            </SectionLabel>
            <ListGroup layout={layout}>
              {incoming.map((req) => {
                const person = req.requester ?? {};
                const name = primaryName(person);
                return (
                  <PersonRow
                    key={req.id}
                    person={person}
                    subtitle={
                      <span className="text-theme-muted">
                        Wants to be your friend
                      </span>
                    }
                    actions={
                      <>
                        <PillButton
                          layout={layout}
                          variant="ghost"
                          onClick={() => d.decline(req.id, 'declined')}
                        >
                          Decline
                        </PillButton>
                        <PillButton
                          layout={layout}
                          onClick={() => d.accept(req.id, name)}
                        >
                          Accept
                        </PillButton>
                      </>
                    }
                    layout={layout}
                  />
                );
              })}
            </ListGroup>
          </div>
        )}
        {outgoing.length > 0 && (
          <div>
            <SectionLabel layout={layout} count={outgoing.length}>
              Sent
            </SectionLabel>
            <ListGroup layout={layout}>
              {outgoing.map((req) => (
                <PersonRow
                  key={req.id}
                  person={req.addressee ?? {}}
                  subtitle={
                    <span className="text-theme-muted">
                      Waiting for a reply
                    </span>
                  }
                  actions={
                    <PillButton
                      layout={layout}
                      variant="ghost"
                      onClick={() => d.decline(req.id, 'cancelled')}
                    >
                      Cancel
                    </PillButton>
                  }
                  layout={layout}
                />
              ))}
            </ListGroup>
          </div>
        )}
      </div>
    );
  } else {
    const list = d.tab === 'online' ? d.visible.online : d.visible.all;
    body = !hasAnything ? (
      <EmptyState
        layout={layout}
        icon="users"
        title="No friends yet"
        body="Add people by username or email to message and call them."
        action={
          <PillButton layout={layout} onClick={() => d.setTab('add')}>
            <FriendsGlyph name="userPlus" className="w-3.5 h-3.5" />
            Add friend
          </PillButton>
        }
      />
    ) : list.length === 0 ? (
      filtering ? (
        noMatch
      ) : (
        <EmptyState
          layout={layout}
          icon="users"
          title="Nobody's online"
          body="Your friends will show up here when they're around."
          action={
            <PillButton
              layout={layout}
              variant="ghost"
              onClick={() => d.setTab('all')}
            >
              See all friends
            </PillButton>
          }
        />
      )
    ) : (
      <div>
        <SectionLabel layout={layout} count={list.length}>
          {d.tab === 'online' ? 'Online' : 'All friends'}
        </SectionLabel>
        {friendRows(list)}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {hasAnything && (
        <FilterField
          value={d.filter}
          onChange={d.setFilter}
          placeholder={
            d.tab === 'requests' ? 'Search requests' : 'Search friends'
          }
          layout={layout}
        />
      )}
      {body}
    </div>
  );
}
