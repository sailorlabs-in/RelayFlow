'use client';

import React, { useRef, useState } from 'react';

import { IconChevronDown, IconHash, IconLock } from '@/components/Icons';
import { gsap, MOTION_OK, useGSAP } from '@/components/motion/gsap';
import { IconVolume } from '@/features/voice/components/VoiceIcons';

import type { Presence } from '../parts/ChatParts';
import { Avatar, FeedRow, RelayPoint } from '../parts/ChatParts';

/** Same condition as .lp-pin in landing.css */
const PINNED = `(min-width: 1024px) and (min-height: 660px) and ${MOTION_OK}`;

const ROLE_COLORS = { organiser: '#f59e0b', photographer: '#ec4899' };

type Role = 'organiser' | 'member';

const ROLE_VIEWS: { id: Role; label: string }[] = [
  { id: 'organiser', label: 'Organiser' },
  { id: 'member', label: 'Member' },
];

const STEPS = [
  {
    title: 'Sort channels into sections',
    text: 'Keep the plans, the photos and the chatter apart.',
  },
  {
    title: 'Hand out roles',
    text: 'Each role gets its own colour, and you choose what it can do.',
  },
  {
    title: 'Keep some sections private',
    text: 'Pick the roles that can open a section. Nobody else sees it.',
  },
];

const MEMBERS: {
  name: string;
  presence: Presence;
  role?: keyof typeof ROLE_COLORS;
}[] = [
  { name: 'Ada', presence: 'online', role: 'organiser' },
  { name: 'Ravi', presence: 'away', role: 'photographer' },
  { name: 'Tom', presence: 'online' },
  { name: 'Maya', presence: 'dnd' },
  { name: 'Leo', presence: 'offline' },
];

function Section({
  name,
  isPrivate = false,
  children,
}: {
  name: string;
  isPrivate?: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div>
      <span
        data-channel
        className="flex items-center gap-1 px-1.5 py-1 text-[0.75rem] font-bold text-theme-muted"
      >
        <IconChevronDown />
        {name}
        {isPrivate && (
          <span className="ml-auto">
            <IconLock size={12} />
          </span>
        )}
      </span>
      {children}
    </div>
  );
}

function Channel({
  name,
  isVoice = false,
  isOn = false,
}: {
  name: string;
  isVoice?: boolean;
  isOn?: boolean;
}): React.JSX.Element {
  return (
    <span data-channel className={`lp-row ${isOn ? 'lp-row-on' : ''}`}>
      {isVoice ? <IconVolume className="h-4 w-4" /> : <IconHash />}
      <span className="truncate">{name}</span>
    </span>
  );
}

/**
 * A group puts itself together. On desktop this is the page's one pinned
 * scene: it follows the scroll while the window stays put (position: sticky).
 * Elsewhere it plays once. The role switch works either way.
 */
export function GroupScene(): React.JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null);
  const [role, setRole] = useState<Role>('organiser');

  useGSAP(
    () => {
      const root = rootRef.current;
      if (!root) {
        return;
      }
      const find = gsap.utils.selector(root);

      const build = (timeline: gsap.core.Timeline) =>
        timeline
          .from(find('[data-open] [data-channel]'), {
            y: 14,
            opacity: 0,
            stagger: 0.12,
          })
          .from(find('[data-member]'), { x: 18, opacity: 0, stagger: 0.12 })
          .from(
            find('[data-feed-row]'),
            { y: 14, opacity: 0, stagger: 0.18 },
            '<0.2',
          )
          .from(find('[data-private]'), { y: 18, opacity: 0, duration: 0.6 });

      const mm = gsap.matchMedia();
      mm.add(PINNED, () => {
        const timeline = gsap.timeline({
          defaults: { ease: 'power2.out', duration: 0.5 },
          scrollTrigger: {
            trigger: root,
            // The first channels are in place by the time the window sticks
            start: 'top 55%',
            end: 'bottom bottom',
            scrub: 0.4,
          },
        });
        build(timeline);
        timeline
          .fromTo(
            find('.lp-steps-fill'),
            { scaleY: 0 },
            { scaleY: 1, ease: 'none', duration: timeline.duration() },
            0,
          )
          // A moment with everything in place before the page moves on
          .to({}, { duration: 0.7 });
      });
      mm.add(
        `(max-width: 1023.98px) and ${MOTION_OK}, (max-height: 659.98px) and ${MOTION_OK}`,
        () => {
          const stage = find('.lp-window')[0];
          if (stage.getBoundingClientRect().top < window.innerHeight) {
            return;
          }
          build(
            gsap.timeline({
              defaults: { ease: 'power3.out', duration: 0.4 },
              scrollTrigger: { trigger: stage, start: 'top 70%', once: true },
            }),
          ).timeScale(1.5);
        },
      );
      return () => mm.revert();
    },
    { scope: rootRef },
  );

  return (
    <div ref={rootRef} className="lp-pin relative">
      <RelayPoint className="top-16 lp-gutter-l" />
      <div className="lp-pin-stage">
        <div className="lp-wrap grid items-center gap-12 py-20 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] lg:gap-16 lg:py-16">
          <div>
            <h2 className="lp-title lp-title-lg">
              Give your group a proper home
            </h2>
            <ol className="lp-steps mt-9 lg:mt-11">
              <li aria-hidden className="lp-steps-track" />
              <li aria-hidden className="lp-steps-fill" />
              {STEPS.map(({ title, text }) => (
                <li key={title}>
                  <h3 className="lp-h3">{title}</h3>
                  <p className="lp-text mt-1">{text}</p>
                </li>
              ))}
            </ol>
          </div>

          <div className="min-w-0">
            <div
              aria-hidden
              className="lp-window grid h-[27rem] min-[380px]:grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)] sm:grid-cols-[13rem_minmax(0,1fr)] lg:h-[31rem] xl:grid-cols-[13rem_minmax(0,1fr)_11rem]"
            >
              <div className="lp-side lp-rule flex flex-col gap-2.5 border-r p-2.5">
                <span className="lp-rule truncate border-b px-1.5 pt-1 pb-3 font-semibold">
                  Sunday runners
                </span>
                <div data-open className="flex flex-col gap-2.5">
                  <Section name="General">
                    <Channel name="welcome" />
                    <Channel name="route-ideas" isOn />
                    <Channel name="photos" />
                  </Section>
                  <Section name="Hang out">
                    <Channel name="Warm-up" isVoice />
                  </Section>
                </div>
                <div data-private>
                  <div
                    className="lp-private"
                    data-hidden={role === 'member' || undefined}
                  >
                    <Section name="Organisers" isPrivate>
                      <Channel name="budget" />
                      <Channel name="race-day" />
                    </Section>
                  </div>
                </div>
              </div>

              <div className="hidden min-w-0 flex-col min-[380px]:flex">
                <span className="lp-rule flex items-center gap-2 border-b px-4 py-3.5 font-semibold">
                  <span className="text-theme-muted">
                    <IconHash />
                  </span>
                  route-ideas
                </span>
                <div className="flex min-h-0 flex-1 flex-col justify-end gap-5 overflow-hidden p-4">
                  <FeedRow
                    name="Ada"
                    roleColor={ROLE_COLORS.organiser}
                    time="09:12"
                  >
                    River loop this week? It&apos;s flat, about 8 km.
                  </FeedRow>
                  <FeedRow name="Tom" time="09:14">
                    Yes please. My knees say thank you.
                  </FeedRow>
                  <FeedRow
                    name="Ravi"
                    roleColor={ROLE_COLORS.photographer}
                    time="09:20"
                  >
                    Good light there in the morning. I&apos;ll bring the camera.
                  </FeedRow>
                </div>
              </div>

              <div className="lp-side lp-rule hidden flex-col gap-1 border-l p-2.5 xl:flex">
                <span className="px-1.5 py-1 text-[0.75rem] font-bold text-theme-muted">
                  Members
                </span>
                {MEMBERS.map(({ name, presence, role: memberRole }) => (
                  <span
                    key={name}
                    data-member
                    className="flex items-center gap-2.5 px-1.5 py-1.5 text-[0.875rem]"
                  >
                    <Avatar name={name} presence={presence} size="1.875rem" />
                    <span className="leading-tight">
                      <span
                        className={memberRole ? 'lp-role-name block' : 'block'}
                        style={
                          memberRole
                            ? ({
                                '--role': ROLE_COLORS[memberRole],
                              } as React.CSSProperties)
                            : undefined
                        }
                      >
                        {name}
                      </span>
                      {memberRole && (
                        <span className="lp-meta block capitalize">
                          {memberRole}
                        </span>
                      )}
                    </span>
                  </span>
                ))}
              </div>
            </div>

            <fieldset className="m-0 mt-5 flex flex-wrap items-center gap-x-3 gap-y-2 border-0 p-0">
              <legend className="float-left mr-1 p-0 text-[0.9375rem] font-medium">
                See it as
              </legend>
              {ROLE_VIEWS.map(({ id, label }) => (
                <label key={id} className="lp-choice">
                  <input
                    type="radio"
                    name="landing-role"
                    value={id}
                    checked={role === id}
                    onChange={() => setRole(id)}
                  />
                  <span>{label}</span>
                </label>
              ))}
              <span
                role="status"
                className="lp-text w-full text-[0.9375rem] sm:w-auto"
              >
                {role === 'organiser'
                  ? 'The Organisers section is there.'
                  : 'The Organisers section is gone.'}
              </span>
            </fieldset>
          </div>
        </div>
      </div>
    </div>
  );
}
