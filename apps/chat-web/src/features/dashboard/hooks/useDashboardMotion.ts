import type { RefObject } from 'react';

import { gsap, useMotion } from '@/components/motion/gsap';

/**
 * Desktop shell entrance: the rail, the sidebar and the chat panel settle
 * into place together, once, in under half a second.
 *
 * Each panel moves as one block. Transform and opacity only: these panels
 * are blurred glass, and a filter or a per-item cascade would recompute that
 * blur on every frame. Their Tailwind `transition-*` classes are switched
 * off for the duration (they would chase each GSAP frame) and restored by
 * clearProps.
 */
export function useDashboardMotion(
  shellRef: RefObject<HTMLDivElement | null>,
  ready: boolean,
): void {
  useMotion(
    (shell) => {
      const q = gsap.utils.selector(shell);
      const rail = q('.group-rail');
      const sidebar = q('[data-shell="nav"] > .glass-panel:not(.group-rail)');
      const main = q('[data-shell="main"]');

      gsap.set([...rail, ...sidebar, ...main], { transition: 'none' });

      gsap
        .timeline({
          defaults: {
            ease: 'power3.out',
            duration: 0.4,
            force3D: true,
            clearProps: 'transform,opacity,transition',
          },
        })
        .from(rail, { x: -16, opacity: 0 }, 0)
        .from(sidebar, { x: -12, opacity: 0 }, 0.04)
        .from(main, { y: 12, opacity: 0 }, 0.08);
    },
    { scope: shellRef, dependencies: [ready] },
  );
}
