import type { RefObject } from 'react';

import { gsap, useMotion } from '@/components/motion/gsap';

/**
 * Desktop shell entrance: the group rail slides in and its icons pop one by
 * one, then the sidebar and the chat panel rise into place.
 *
 * Many of these elements carry Tailwind `transition-*` classes, which would
 * smear every GSAP frame; transitions are switched off for the duration and
 * restored by clearProps.
 */
export function useDashboardMotion(
  shellRef: RefObject<HTMLDivElement | null>,
  ready: boolean,
): void {
  useMotion(
    (shell) => {
      const q = gsap.utils.selector(shell);
      const rail = q('.group-rail');
      const railItems = q(
        '.group-rail > *:not(.custom-scrollbar), .group-rail .custom-scrollbar > *',
      );
      const sidebar = q('[data-shell="nav"] > .glass-panel');
      const sidebarParts = q('[data-shell="nav"] > .glass-panel > *');
      const main = q('[data-shell="main"]');

      const all = [...rail, ...railItems, ...sidebar, ...sidebarParts, ...main];
      gsap.set(all, { transition: 'none' });
      const clearProps = 'transform,opacity,filter,transition';

      gsap
        .timeline({ defaults: { ease: 'expo.out', clearProps } })
        .from(rail, { x: -90, opacity: 0, duration: 0.9 }, 0)
        .from(
          railItems,
          {
            scale: 0,
            opacity: 0,
            rotation: -25,
            duration: 0.7,
            ease: 'back.out(2.4)',
            stagger: 0.045,
          },
          0.2,
        )
        .from(
          sidebar,
          { x: -50, opacity: 0, filter: 'blur(8px)', duration: 0.9 },
          0.12,
        )
        .from(
          sidebarParts,
          { y: 18, opacity: 0, duration: 0.7, stagger: 0.07 },
          0.3,
        )
        .from(
          main,
          {
            y: 40,
            scale: 0.97,
            opacity: 0,
            filter: 'blur(10px)',
            duration: 1,
          },
          0.22,
        );
    },
    { scope: shellRef, dependencies: [ready] },
  );
}
