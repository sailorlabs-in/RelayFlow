'use client';

import React from 'react';

import type { User } from '@/store/slices/authSlice';
import type { FriendsDirectory } from '@/features/friends/hooks/useFriendsDirectory';
import { primaryName } from '@/features/friends/utils/friendIdentity';
import { RelayLoader } from '@/components/loaders/RelayLoader';
import { FriendsGlyph } from './FriendsGlyph';
import type { FriendsLayout } from './FriendsParts';
import {
  EmptyState,
  ListGroup,
  PersonRow,
  PillButton,
  SectionLabel,
  StateTag,
} from './FriendsParts';

/** Find people by exact username or email and send them a request. */
export function AddFriendView({
  directory,
  layout,
}: {
  directory: FriendsDirectory;
  layout: FriendsLayout;
}): React.JSX.Element {
  const { search, relationOf, sendRequest, accept } = directory;
  const mobile = layout === 'mobile';
  const typed = search.query.trim().length;
  const needsMore = typed > 0 && typed < search.minChars;
  const showResults =
    !search.loading && !search.error && search.results.length > 0;
  const showNone =
    !search.loading &&
    !search.error &&
    search.hasSearched &&
    typed >= search.minChars &&
    search.results.length === 0;

  const actionFor = (person: User): React.ReactNode => {
    const relation = relationOf(person);
    switch (relation.kind) {
      case 'self':
        return <StateTag layout={layout}>You</StateTag>;
      case 'friend':
        return (
          <StateTag layout={layout}>
            <FriendsGlyph name="check" className="w-3.5 h-3.5" />
            Friends
          </StateTag>
        );
      case 'sent':
        return <StateTag layout={layout}>Requested</StateTag>;
      case 'incoming':
        return (
          <PillButton
            layout={layout}
            onClick={() => accept(relation.requestId, primaryName(person))}
          >
            Accept
          </PillButton>
        );
      default:
        return (
          <PillButton layout={layout} onClick={() => sendRequest(person)}>
            <FriendsGlyph name="userPlus" className="w-3.5 h-3.5" />
            Add
          </PillButton>
        );
    }
  };

  return (
    <section className={mobile ? 'flex flex-col gap-4' : 'max-w-xl'}>
      {!mobile && (
        <header className="mb-4">
          <h3 className="m-0 text-[18px] font-bold tracking-tight text-theme-primary">
            Add a friend
          </h3>
          <p className="m-0 mt-1 text-[13px] text-theme-muted">
            Search by their exact username or email address.
          </p>
        </header>
      )}

      <label
        className={`flex items-center gap-2.5 text-theme-muted ${
          mobile
            ? 'liquid-glass shadow-none! h-12 px-4 rounded-full'
            : 'friends-field h-12 px-4 rounded-2xl'
        }`}
      >
        <FriendsGlyph name="search" className="w-4.5 h-4.5" />
        <input
          type="search"
          enterKeyHint="search"
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          autoFocus={!mobile}
          placeholder="Username or email"
          value={search.query}
          onChange={(e) => search.change(e.target.value)}
          className="flex-1 min-w-0 h-full bg-transparent border-none outline-none text-[16px] md:text-[14.5px] text-theme-primary placeholder:text-theme-muted"
        />
        {search.loading ? (
          <RelayLoader size="sm" label="Searching" />
        ) : (
          search.query && (
            <button
              type="button"
              onClick={search.clear}
              aria-label="Clear search"
              className="grid place-items-center w-8 h-8 -mr-2 rounded-full border-0 bg-transparent text-theme-muted hover:text-theme-primary cursor-pointer"
            >
              <FriendsGlyph name="close" className="w-3.5 h-3.5" />
            </button>
          )
        )}
      </label>

      <p
        className={`m-0 text-theme-muted ${
          mobile ? 'px-4 text-[13px]' : 'mt-2.5 px-1 text-[12px]'
        }`}
      >
        {needsMore
          ? `Keep typing: ${search.minChars - typed} more character${
              search.minChars - typed === 1 ? '' : 's'
            }.`
          : 'People who hide their profile from search won’t appear.'}
      </p>

      {search.error && !search.loading && (
        <p
          role="alert"
          className={`m-0 rounded-xl px-3.5 py-2.5 text-[13px] text-(--danger) bg-(--danger-bg) border border-(--danger-border) ${
            mobile ? '' : 'mt-4'
          }`}
        >
          {search.error}
        </p>
      )}

      {showResults && (
        <div className={mobile ? '' : 'mt-5'}>
          <SectionLabel layout={layout} count={search.results.length}>
            Results
          </SectionLabel>
          <ListGroup layout={layout}>
            {search.results.map((person) => (
              <PersonRow
                key={person.id}
                person={person}
                subtitle={
                  <span className="text-theme-muted">{person.email}</span>
                }
                actions={actionFor(person)}
                layout={layout}
              />
            ))}
          </ListGroup>
        </div>
      )}

      {showNone && (
        <EmptyState
          layout={layout}
          icon="search"
          title="No one found"
          body={`Nobody matches “${search.query.trim()}”. Check the spelling, or try their email.`}
        />
      )}

      {!search.query && (
        <EmptyState
          layout={layout}
          icon="userPlus"
          title="Find your people"
          body="Type a username or email above. Results show up after 3 characters."
        />
      )}
    </section>
  );
}
