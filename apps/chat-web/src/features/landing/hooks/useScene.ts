'use client';

import type { RefObject } from 'react';

import { gsap, ScrollTrigger, useMotion } from '@/components/motion/gsap';

/**
 * Plays a short scene once, when it scrolls into view.
 *
 * The markup is always the finished scene. `build` describes how to get there
 * with `.from()` tweens, and the scene is only rewound while it is still below
 * the screen: without JavaScript, with reduced motion, or when the visitor is
 * already looking at it, the finished scene simply stays.
 */
export function useScene(
  scope: RefObject<HTMLElement | null>,
  build: (timeline: gsap.core.Timeline, root: HTMLElement) => void,
): void {
  useMotion(
    (root) => {
      if (root.getBoundingClientRect().top < window.innerHeight) {
        return;
      }
      const timeline = gsap.timeline({
        paused: true,
        defaults: { ease: 'power3.out', duration: 0.5, force3D: true },
      });
      build(timeline, root);
      ScrollTrigger.create({
        trigger: root,
        start: 'top 72%',
        once: true,
        onEnter: () => timeline.play(),
      });
      // Tabbing into a scene finishes it, so focus never lands on a control
      // that has not appeared yet
      const finish = () => timeline.progress(1);
      root.addEventListener('focusin', finish, { once: true });
      return () => root.removeEventListener('focusin', finish);
    },
    { scope },
  );
}
