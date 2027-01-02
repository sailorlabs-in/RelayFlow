'use client';

import Link from 'next/link';
import React, { useRef } from 'react';

import { gsap } from '@/components/motion/gsap';

import { LINKS } from '../copy';
import { useScene } from '../hooks/useScene';
import { RelayPoint } from '../parts/ChatParts';

/** A chat bubble drawn from the tip of its tail, like the one in the logo. */
const BUBBLE =
  'M40 604 C86 566 112 522 110 474 C70 422 48 362 48 292 C48 130 220 24 500 24 C780 24 952 130 952 292 C952 454 780 560 500 560 C402 560 316 550 244 528 C192 566 122 594 40 604 Z';

/** Where the relay line ends: it draws the bubble around the last button. */
export function ClosingBubble(): React.JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null);

  useScene(rootRef, (timeline, root) => {
    const find = gsap.utils.selector(root);
    timeline.fromTo(
      find('path'),
      { strokeDasharray: '1 1', strokeDashoffset: 1 },
      {
        strokeDashoffset: 0,
        duration: 1.8,
        ease: 'power2.inOut',
        clearProps: 'strokeDasharray,strokeDashoffset',
      },
      0.2,
    );
  });

  return (
    <div
      ref={rootRef}
      className="relative isolate flex w-full max-w-4xl flex-col items-center justify-center gap-8 px-8 pt-16 pb-24 text-center sm:px-24 sm:pt-28 sm:pb-36"
    >
      <svg
        aria-hidden
        viewBox="0 0 1000 616"
        preserveAspectRatio="none"
        className="lp-closing-bubble"
      >
        <path
          d={BUBBLE}
          pathLength={1}
          vectorEffect="non-scaling-stroke"
          className="lp-relay-glow"
        />
        <path
          d={BUBBLE}
          pathLength={1}
          vectorEffect="non-scaling-stroke"
          className="lp-relay-core opacity-90!"
        />
      </svg>
      <RelayPoint className="bottom-[2%] left-[4%]" />
      <h2 className="lp-title lp-title-lg">Bring your people together</h2>
      <Link prefetch={false} href={LINKS.signUp} className="lp-btn lp-btn-main">
        Create account
      </Link>
    </div>
  );
}
