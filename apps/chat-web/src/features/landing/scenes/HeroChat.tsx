'use client';

import React, { useEffect, useRef, useState } from 'react';

import { IconHash, IconSearch } from '@/components/Icons';
import { gsap, ScrollTrigger, useMotion } from '@/components/motion/gsap';

import type { Presence } from '../parts/ChatParts';
import { Avatar, Bubble, Reaction, TypingDots } from '../parts/ChatParts';

const CHATS: {
  name: string;
  last: string;
  presence?: Presence;
  isGroup?: boolean;
}[] = [
  { name: 'Maya', last: 'See you at the station', presence: 'online' },
  { name: 'Sunday runners', last: 'Tom: 8 am by the bridge', isGroup: true },
  { name: 'Leo', last: 'That worked, thanks', presence: 'away' },
  { name: 'Book club', last: 'Ada: I finished it!', isGroup: true },
  { name: 'Nina', last: 'Photo', presence: 'offline' },
  { name: 'Ravi', last: 'Call you at six', presence: 'dnd' },
];

const GAP = 14;

/**
 * The hero's chat window. The markup is the finished conversation; the
 * timeline takes the last two messages back and plays them in again, in a
 * calm loop that stops off screen and whenever the visitor pauses it.
 */
export function HeroChat(): React.JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null);
  const timelineRef = useRef<gsap.core.Timeline | null>(null);
  const isPausedRef = useRef(false);
  const [isPaused, setIsPaused] = useState(false);
  const [width, setWidth] = useState(0);

  // Message heights drive the scroll offsets, so a new width rebuilds them
  useEffect(() => {
    const root = rootRef.current;
    if (!root) {
      return;
    }
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.round(entry.contentRect.width)),
    );
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  useMotion(
    (root) => {
      if (!width) {
        return;
      }
      const find = <T extends HTMLElement>(selector: string) =>
        root.querySelector<T>(selector) as T;
      const feed = find('[data-feed]');
      const incoming = find('[data-step="incoming"]');
      const outgoing = find('[data-step="outgoing"]');
      const typing = find('[data-typing]');
      const sent = outgoing.querySelector('[data-tick="sent"]');
      const read = outgoing.querySelector('[data-tick="read"]');
      const reaction = outgoing.querySelector('[data-reaction]');

      const outgoingShift = outgoing.offsetHeight + GAP;
      const allShift = outgoingShift + incoming.offsetHeight + GAP;
      const typingShift = allShift - typing.offsetHeight - GAP;

      const timeline = gsap
        .timeline({
          paused: true,
          repeat: -1,
          defaults: { duration: 0.45, ease: 'power2.out' },
        })
        // Take the last two messages back
        .to([incoming, outgoing], { opacity: 0, duration: 0.3 }, 1.4)
        .to(feed, { y: allShift, duration: 0.6, ease: 'power2.inOut' }, '<0.1')
        .set(sent, { opacity: 1 })
        .set(read, { opacity: 0 })
        .set(reaction, { scale: 0 })
        // Maya types
        .to(feed, { y: typingShift }, '+=0.5')
        .to(typing, { opacity: 1, duration: 0.25 }, '<0.1')
        .to(
          typing.querySelectorAll('i'),
          {
            keyframes: { y: [0, -4, 0], opacity: [0.5, 1, 0.5] },
            duration: 0.9,
            ease: 'sine.inOut',
            stagger: 0.15,
            repeat: 1,
          },
          '<',
        )
        // The message lands
        .to(typing, { opacity: 0, duration: 0.15 })
        .to(feed, { y: outgoingShift }, '<')
        .fromTo(
          incoming,
          { opacity: 0, y: 10 },
          { opacity: 1, y: 0, immediateRender: false },
          '<',
        )
        // You answer; one tick becomes two
        .to(feed, { y: 0 }, '+=1.3')
        .fromTo(
          outgoing,
          { opacity: 0, y: 10 },
          { opacity: 1, y: 0, immediateRender: false },
          '<',
        )
        .to(sent, { opacity: 0, duration: 0.2 }, '+=0.9')
        .to(read, { opacity: 1, duration: 0.2 }, '<')
        .to(
          reaction,
          { scale: 1, duration: 0.5, ease: 'back.out(2.4)' },
          '+=0.6',
        )
        .to({}, { duration: 2.6 });

      timelineRef.current = timeline;
      const trigger = ScrollTrigger.create({
        trigger: root,
        start: 'top bottom',
        end: 'bottom top',
        onToggle: ({ isActive }) =>
          timeline.paused(!isActive || isPausedRef.current),
      });
      timeline.paused(!trigger.isActive || isPausedRef.current);

      return () => {
        timelineRef.current = null;
      };
    },
    { scope: rootRef, dependencies: [width], revertOnUpdate: true },
  );

  const togglePause = () => {
    const next = !isPaused;
    isPausedRef.current = next;
    setIsPaused(next);
    timelineRef.current?.paused(next);
  };

  return (
    <div ref={rootRef} className="lp-window">
      <div
        aria-hidden
        className="grid h-[29rem] sm:h-[33rem] md:grid-cols-[13.5rem_minmax(0,1fr)] lg:h-[36rem]"
      >
        <div className="lp-side lp-rule hidden flex-col border-r p-3 md:flex">
          <span className="lp-field mb-3 flex min-h-0! items-center gap-2 py-2! text-[0.8125rem]! text-theme-muted">
            <IconSearch />
            Search
          </span>
          {CHATS.map((chat, index) => (
            <div
              key={chat.name}
              className={`lp-row gap-2.5! py-2! ${index === 0 ? 'lp-row-on' : ''}`}
            >
              {chat.isGroup ? (
                <span className="lp-avatar rounded-xl! bg-none! bg-(--lp-tint)! text-(--lp-ink)!">
                  <IconHash />
                </span>
              ) : (
                <Avatar name={chat.name} presence={chat.presence} />
              )}
              <span className="min-w-0 leading-tight">
                <span className="block truncate font-semibold text-(--text-primary)">
                  {chat.name}
                </span>
                <span className="lp-meta block truncate text-[0.75rem] font-normal">
                  {chat.last}
                </span>
              </span>
            </div>
          ))}
        </div>

        <div className="flex min-h-0 min-w-0 flex-col">
          <div className="lp-rule flex items-center gap-3 border-b px-4 py-3">
            <Avatar name="Maya" presence="online" />
            <span className="leading-tight">
              <span className="block text-[0.9375rem] font-semibold">Maya</span>
              <span className="lp-meta text-[0.75rem]">Online</span>
            </span>
          </div>

          <div className="lp-feed-mask relative min-h-0 flex-1 overflow-hidden">
            <div
              data-feed
              className="absolute inset-x-0 bottom-0 flex flex-col px-4 pt-4 pb-2"
              style={{ gap: GAP }}
            >
              <Bubble time="18:02">Did you book Saturday?</Bubble>
              <Bubble out time="18:03" ticks>
                Yes! Four seats, leaving at 9:40
              </Bubble>
              <Bubble time="18:03">You&apos;re the best</Bubble>
              <Bubble out time="18:04" ticks>
                I still need someone to bring breakfast
              </Bubble>
              <div data-step="incoming" className="relative">
                <span
                  data-typing
                  className="absolute top-0 left-0 inline-flex opacity-0"
                >
                  <TypingDots />
                </span>
                <Bubble time="18:06">On it. Cinnamon buns for everyone</Bubble>
              </div>
              <div data-step="outgoing">
                <Bubble
                  out
                  time="18:06"
                  ticks
                  reactions={<Reaction emoji="❤️" />}
                >
                  See you at the station
                </Bubble>
              </div>
            </div>
          </div>

          <div className="p-3">
            <span className="lp-field flex items-center text-[0.9375rem]! text-theme-muted">
              Message Maya
            </span>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={togglePause}
        aria-pressed={isPaused}
        aria-label="Pause the example chat"
        className="lp-icon-btn absolute top-2.5 right-3 text-theme-muted! motion-reduce:hidden"
      >
        <svg
          aria-hidden
          viewBox="0 0 24 24"
          fill="currentColor"
          className="h-4.5 w-4.5"
        >
          {isPaused ? (
            <path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5z" />
          ) : (
            <path d="M8 5h2.5v14H8zM13.5 5H16v14h-2.5z" />
          )}
        </svg>
      </button>
    </div>
  );
}
