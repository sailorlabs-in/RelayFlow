'use client';

import React, { useRef } from 'react';

import {
  IconChat,
  IconHash,
  IconPeople,
  IconSettings,
} from '@/components/Icons';
import { gsap } from '@/components/motion/gsap';

import { useScene } from '../hooks/useScene';
import { Avatar, Bubble, RelayPoint } from '../parts/ChatParts';

/**
 * The desktop window narrows into the phone. Only transforms move: the two
 * end caps slide in and the flat middle scales (see .lp-device). On small
 * screens the view also moves closer, so the phone ends up full size.
 */
export function DeviceScene(): React.JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null);

  useScene(rootRef, (timeline, root) => {
    const find = gsap.utils.selector(root);
    const device = find('.lp-device')[0];
    const middle = find('.lp-device-mid')[0];
    const width = device.offsetWidth;
    const phone = find('.lp-device-screen')[0].offsetWidth;
    const travel = (width - phone) / 2;
    const stretch = (middle.offsetWidth + travel * 2) / middle.offsetWidth;
    const fit = Math.min(1, (root.offsetWidth - 32) / width);
    const move = { duration: 1.1, ease: 'power3.inOut' };

    timeline
      .from(device, { scale: fit, ...move }, 0.9)
      .from(find('.lp-device-cap--l'), { x: -travel, ...move }, 0.9)
      .from(find('.lp-device-cap--r'), { x: travel, ...move }, 0.9)
      .from(middle, { scaleX: stretch, ...move }, 0.9)
      .fromTo(
        find('.lp-device-side'),
        { opacity: 1, x: 0 },
        {
          opacity: 0,
          x: (index: number) => (index === 0 ? 60 : -60),
          duration: 0.5,
          ease: 'power2.in',
        },
        0.9,
      )
      .from(find('.lp-device-ghost'), { opacity: 0, duration: 0.4 }, 1.3)
      .from(find('[data-dock]'), { y: 24, opacity: 0 }, 1.8);
  });

  return (
    <div ref={rootRef} className="relative overflow-x-clip">
      <RelayPoint className="top-4 lp-gutter-r" />
      <RelayPoint className="bottom-4 left-2 lg:left-[16%]" />
      <div aria-hidden className="lp-device text-left">
        <div className="lp-device-ghost" />
        <div className="lp-device-mid" />
        <div className="lp-device-cap lp-device-cap--l" />
        <div className="lp-device-cap lp-device-cap--r" />

        <div className="lp-device-side left-4 flex flex-col gap-1">
          {['welcome', 'route-ideas', 'photos'].map((name, index) => (
            <span
              key={name}
              className={`lp-row ${index === 1 ? 'lp-row-on' : ''}`}
            >
              <IconHash />
              {name}
            </span>
          ))}
        </div>
        <div className="lp-device-side right-4 flex flex-col gap-3 pl-6">
          {['Ada', 'Tom', 'Ravi', 'Maya'].map((name) => (
            <span
              key={name}
              className="flex items-center gap-2.5 text-[0.875rem]"
            >
              <Avatar name={name} presence="online" size="1.875rem" />
              {name}
            </span>
          ))}
        </div>

        <div className="lp-device-screen flex flex-col">
          <span className="lp-rule flex items-center gap-2 border-b px-4 py-3.5 text-[0.9375rem] font-semibold">
            <span className="text-theme-muted">
              <IconHash />
            </span>
            route-ideas
          </span>
          <div className="flex flex-1 flex-col justify-end gap-2.5 px-3.5 pb-4">
            <Bubble name="Ada">River loop this week?</Bubble>
            <Bubble out>I&apos;m in</Bubble>
            <Bubble name="Tom">See you at eight</Bubble>
          </div>
          <div
            data-dock
            className="lp-side lp-rule mx-3 mb-3 flex justify-around rounded-2xl border py-3 text-theme-muted [&_svg]:h-4.5 [&_svg]:w-4.5"
          >
            <span className="text-(--lp-ink)">
              <IconChat />
            </span>
            <IconPeople />
            <IconSettings />
          </div>
        </div>
      </div>
    </div>
  );
}
