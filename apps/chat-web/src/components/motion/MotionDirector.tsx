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
 * - Anything else springs in with a slight 3D tilt, and its direct children
 *   follow in a short cascade.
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

        if (isSheet) {
          gsap.from(el, {
            yPercent: 100,
            duration: 0.55,
            ease: 'expo.out',
            clearProps: 'transform',
          });
          return;
        }

        gsap.from(el, {
          y: 36,
          scale: 0.86,
          rotationX: 14,
          opacity: 0,
          transformPerspective: 1000,
          transformOrigin: '50% 0%',
          duration: 0.7,
          ease: 'back.out(1.5)',
          clearProps: 'transform,opacity',
        });

        const parts = Array.from(el.children).filter(
          (c): c is HTMLElement =>
            c instanceof HTMLElement && !c.className.includes('animate-'),
        );
        if (parts.length > 1 && parts.length < 12) {
          gsap.from(parts, {
            y: 14,
            opacity: 0,
            duration: 0.5,
            delay: 0.12,
            stagger: 0.05,
            ease: 'power3.out',
            clearProps: 'transform,opacity',
          });
        }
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

      const observer = new MutationObserver((records) => {
        for (const record of records) {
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
