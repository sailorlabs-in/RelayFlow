'use client';

import React, { useRef } from 'react';

import { PRESENCE_DOT_COLORS } from '@chat-app/shared-constants';

import { gsap } from '@/components/motion/gsap';

import { useScene } from '../hooks/useScene';
import type { Presence } from '../parts/ChatParts';
import { Avatar } from '../parts/ChatParts';

const FRIENDS: { name: string; presence: Presence; status: string }[] = [
  { name: 'Nina', presence: 'online', status: 'Online' },
  { name: 'Leo', presence: 'away', status: 'Away' },
  { name: 'Ravi', presence: 'dnd', status: 'Do not disturb' },
  { name: 'Ada', presence: 'offline', status: 'Offline' },
];

/** Sam accepts a request and the list comes to life. */
export function PresenceScene(): React.JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null);

  useScene(rootRef, (timeline, root) => {
    const find = gsap.utils.selector(root);
    timeline
      .from(find('[data-friend]'), { x: -14, opacity: 0, stagger: 0.09 })
      .from(
        find('[data-pip]'),
        { scale: 0, stagger: 0.14, ease: 'back.out(3)' },
        '<0.3',
      )
      .fromTo(
        find('[data-request="sent"]'),
        { opacity: 1 },
        { opacity: 0, duration: 0.2 },
        '+=0.7',
      )
      .from(find('[data-request="accepted"]'), { opacity: 0, y: 6 }, '<0.1');
  });

  return (
    <div ref={rootRef} aria-hidden className="flex flex-col gap-4">
      {FRIENDS.map(({ name, presence, status }) => (
        <span key={name} data-friend className="flex items-center gap-3.5">
          <Avatar name={name} presence={presence} size="2.75rem" />
          <span className="leading-tight">
            <span className="block font-semibold">{name}</span>
            <span className="flex items-center gap-1.5 text-[0.875rem] text-theme-muted">
              <i
                className="h-1.5 w-1.5 rounded-full"
                style={{ background: PRESENCE_DOT_COLORS[presence] }}
              />
              {status}
            </span>
          </span>
        </span>
      ))}
      <span
        data-friend
        className="lp-rule flex items-center gap-3.5 border-t pt-4"
      >
        <Avatar name="Sam" size="2.75rem" />
        <span className="leading-tight">
          <span className="block font-semibold">Sam</span>
          <span className="lp-stack text-[0.875rem]">
            <span data-request="sent" className="text-theme-muted opacity-0">
              Request sent
            </span>
            <span
              data-request="accepted"
              className="font-semibold text-(--lp-ink)"
            >
              Accepted
            </span>
          </span>
        </span>
      </span>
    </div>
  );
}
