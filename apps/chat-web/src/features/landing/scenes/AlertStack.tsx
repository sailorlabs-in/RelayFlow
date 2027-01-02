'use client';

import React, { useRef } from 'react';

import { gsap } from '@/components/motion/gsap';

import { useScene } from '../hooks/useScene';

const ALERTS = ['Who has a spare torch?', 'I do!', 'Meet at the gate at 7'];

function Alert({
  title,
  body,
  time,
}: {
  title: string;
  body: string;
  time: string;
}): React.JSX.Element {
  return (
    <span className="flex items-center gap-3 px-4 py-3">
      <img
        src="/icon-192.png"
        alt=""
        width={36}
        height={36}
        loading="lazy"
        className="h-9 w-9 rounded-[28%]"
      />
      <span className="min-w-0 flex-1 leading-snug">
        <span className="flex justify-between gap-2 text-[0.9375rem]">
          <span className="truncate font-semibold">{title}</span>
          <span className="lp-meta text-[0.75rem]">{time}</span>
        </span>
        <span className="block truncate text-[0.875rem] text-theme-muted">
          {body}
        </span>
      </span>
    </span>
  );
}

/**
 * Three alerts from one chat fold into the newest one; the mention keeps its
 * own. The finished stack leaves the earlier two as edges behind it.
 */
export function AlertStack(): React.JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null);

  useScene(rootRef, (timeline, root) => {
    const find = gsap.utils.selector(root);
    const [first, second, newest] = find('[data-alert]');
    const step = newest.offsetHeight + 10;
    timeline
      .from(find('[data-mention]'), { y: 20, opacity: 0 })
      // Each new alert pushes the earlier ones down…
      .from(first, { opacity: 0, scale: 1, y: 0 }, 0.5)
      .from(second, { opacity: 0, duration: 0.3 }, 1.1)
      .fromTo(
        first,
        { y: 0, scale: 1 },
        { y: step, scale: 1, immediateRender: false },
        1.1,
      )
      .from(newest, { opacity: 0, duration: 0.3 }, 1.7)
      .to(first, { y: step * 2 }, 1.7)
      .fromTo(
        second,
        { y: 0, scale: 1 },
        { y: step, scale: 1, immediateRender: false },
        1.7,
      )
      // …then they fold into one
      .to(
        second,
        { y: 9, scale: 0.94, duration: 0.6, ease: 'power3.inOut' },
        2.8,
      )
      .to(
        first,
        { y: 18, scale: 0.88, duration: 0.6, ease: 'power3.inOut' },
        2.8,
      );
  });

  return (
    <div
      ref={rootRef}
      aria-hidden
      className="relative mx-auto h-56 w-full max-w-88 lg:mx-0"
    >
      <div data-mention className="lp-alert relative mb-2.5">
        <Alert title="Ada mentioned you" body="@Tom are you in?" time="now" />
      </div>
      <div className="relative">
        {ALERTS.map((body, index) => {
          const depth = ALERTS.length - 1 - index;
          return (
            <div
              key={body}
              data-alert
              className="lp-alert absolute inset-x-0 top-0"
              style={{
                transform: `translateY(${depth * 9}px) scale(${1 - depth * 0.06})`,
              }}
            >
              <Alert title="Camping trip" body={body} time="now" />
            </div>
          );
        })}
      </div>
    </div>
  );
}
