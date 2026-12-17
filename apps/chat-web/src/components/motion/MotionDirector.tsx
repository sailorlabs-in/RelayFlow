'use client';

import { useEffect } from 'react';

import { gsap, MOTION_OK } from './gsap';

/** Elements that used to get the CSS slideUp: modals, sheets, popovers. */
const SURFACE = '.animate-slide-up';

/**
 * Gives every modal, bottom sheet and popover a GSAP entrance without
 * touching each component: it watches the DOM for new `.animate-slide-up`
 * surfaces and animates them as they mount.
 *
 * - A surface pinned to the bottom edge of a phone screen is a sheet and
 *   slides up from below.
 * - Anything else rises a few pixels and fades in, briefly.
 *
 * Exits work the same way. When React removes a surface (or the fixed layer
 * holding it), an inert copy is put back in its place and animated out: a
 * sheet drops off the bottom edge, anything else shrinks and fades. Set
 * `data-motion-exited` on a surface that already animated itself out.
 *
 * While it runs, `html[data-gsap]` switches the CSS slideUp off so the two
 * never fight. With reduced motion the director does nothing and the CSS
 * (already shortened by the reduced-motion rule) stays in charge.
 */
export function MotionDirector(): null {
  useEffect(() => {
    const mm = gsap.matchMedia();

    mm.add(MOTION_OK, () => {
      const html = document.documentElement;
      html.dataset.gsap = 'on';

      const animate = (el: HTMLElement) => {
        if (el.dataset.motionDone) {
          return;
        }
        el.dataset.motionDone = '1';

        const rect = el.getBoundingClientRect();
        const isSheet =
          window.innerWidth < 640 &&
          rect.width >= window.innerWidth - 2 &&
          window.innerHeight - rect.bottom < 4;

        el.dataset.motionKind = isSheet ? 'sheet' : 'pop';

        if (isSheet) {
          gsap.from(el, {
            yPercent: 100,
            duration: 0.34,
            ease: 'power3.out',
            force3D: true,
            clearProps: 'transform',
          });
          return;
        }

        // A short, quiet rise. Surfaces are often blurred glass, so keep the
        // tween to transform and opacity and keep it brief: no 3D tilt, no
        // per-child cascade, nothing that repaints the blur for long.
        gsap.from(el, {
          y: 10,
          scale: 0.97,
          opacity: 0,
          duration: 0.26,
          ease: 'power2.out',
          force3D: true,
          clearProps: 'transform,opacity',
        });
      };

      const scan = (node: Node) => {
        if (!(node instanceof HTMLElement)) {
          return;
        }
        if (node.matches(SURFACE)) {
          animate(node);
        }
        node.querySelectorAll<HTMLElement>(SURFACE).forEach(animate);
      };

      const exit = (record: MutationRecord, node: Node) => {
        if (!(node instanceof HTMLElement) || node.dataset.motionGhost) {
          return;
        }
        const surface = node.matches(SURFACE)
          ? node
          : node.querySelector<HTMLElement>(SURFACE);
        if (
          !surface ||
          !surface.dataset.motionDone ||
          surface.dataset.motionExited
        ) {
          return;
        }
        // Only overlays and the surface itself: never replay a whole screen
        // that happened to contain an open modal.
        const isLayer = node.classList.contains('fixed');
        const parent = record.target;
        if (!isLayer && (node !== surface || !parent.isConnected)) {
          return;
        }

        const ghost = node.cloneNode(true) as HTMLElement;
        ghost.removeAttribute('id');
        ghost.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
        ghost.setAttribute('aria-hidden', 'true');
        ghost.inert = true;
        ghost.dataset.motionGhost = '1';
        ghost.style.pointerEvents = 'none';

        if (isLayer) {
          document.body.appendChild(ghost);
        } else {
          const next =
            record.nextSibling?.parentNode === parent
              ? record.nextSibling
              : null;
          parent.insertBefore(ghost, next);
        }

        const ghostSurface = ghost.matches(SURFACE)
          ? ghost
          : ghost.querySelector<HTMLElement>(SURFACE);
        const tl = gsap.timeline({ onComplete: () => ghost.remove() });

        if (surface.dataset.motionKind === 'sheet') {
          tl.to(ghostSurface, {
            yPercent: 100,
            duration: 0.3,
            ease: 'power3.in',
          });
          if (ghost !== ghostSurface) {
            tl.to(ghost, { opacity: 0, duration: 0.14, ease: 'none' }, 0.16);
          }
          return;
        }

        tl.to(ghostSurface, {
          y: 10,
          scale: 0.94,
          duration: 0.2,
          ease: 'power2.in',
        }).to(ghost, { opacity: 0, duration: 0.2, ease: 'power1.in' }, 0);
      };

      const observer = new MutationObserver((records) => {
        for (const record of records) {
          record.removedNodes.forEach((node) => exit(record, node));
          record.addedNodes.forEach(scan);
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      scan(document.body);

      return () => {
        observer.disconnect();
        delete html.dataset.gsap;
      };
    });

    return () => mm.revert();
  }, []);

  return null;
}
