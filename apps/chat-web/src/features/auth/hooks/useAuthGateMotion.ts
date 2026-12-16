import type { RefObject } from 'react';
import { useRef } from 'react';

import {
  gsap,
  hasFinePointer,
  prefersReducedMotion,
  useGSAP,
  useMotion,
} from '@/components/motion/gsap';

interface AuthGateMotionRefs {
  pageRef: RefObject<HTMLDivElement | null>;
  cardRef: RefObject<HTMLDivElement | null>;
  stageRef: RefObject<HTMLDivElement | null>;
  /** Changes whenever a different form is shown. */
  formKey: string;
  authError: string | null | undefined;
}

/**
 * Sign-in screen motion:
 * - an entrance timeline for the card, logo, title letters and feature pills;
 * - drifting orbs and ambient light that never stop;
 * - a pointer spotlight and a slight 3D tilt on mouse devices;
 * - a staggered reveal of the fields every time the form changes;
 * - a shake when a new error appears.
 */
export function useAuthGateMotion({
  pageRef,
  cardRef,
  stageRef,
  formKey,
  authError,
}: AuthGateMotionRefs): void {
  // Entrance, ambient loops and pointer effects: once per mount.
  useMotion(
    (page) => {
      const card = cardRef.current;
      if (!card) {
        return;
      }

      const intro = gsap.timeline({ defaults: { ease: 'expo.out' } });
      intro
        .from('.auth-ambient', { scale: 0.4, opacity: 0, duration: 1.6 }, 0)
        .from(
          card,
          {
            y: 60,
            opacity: 0,
            scale: 0.94,
            rotationX: 10,
            transformPerspective: 1200,
            transformOrigin: '50% 100%',
            duration: 1.1,
          },
          0.05,
        )
        .from(
          '.auth-logo',
          { scale: 0, rotation: -200, duration: 1, ease: 'back.out(2.2)' },
          0.35,
        )
        .from(
          '.auth-letter',
          {
            yPercent: 120,
            rotationX: -90,
            opacity: 0,
            transformOrigin: '50% 100%',
            stagger: 0.045,
            duration: 0.8,
            ease: 'back.out(1.8)',
          },
          0.45,
        )
        .from('.auth-tagline', { y: 16, opacity: 0, duration: 0.7 }, 0.8)
        .from(
          '.auth-pill',
          { x: -48, opacity: 0, stagger: 0.12, duration: 0.8 },
          0.9,
        )
        .from(
          '.auth-mobile-brand',
          { y: -20, opacity: 0, duration: 0.7, ease: 'back.out(1.6)' },
          0.3,
        )
        .from('.auth-theme', { y: -20, opacity: 0, duration: 0.6 }, 0.6);

      // Orbs drift to a new random spot on every repeat.
      gsap.utils.toArray<HTMLElement>('.auth-orb').forEach((orb, i) => {
        gsap.to(orb, {
          x: 'random(-70, 70)',
          y: 'random(-60, 60)',
          scale: 'random(0.75, 1.35)',
          duration: 'random(4, 7)',
          ease: 'sine.inOut',
          repeat: -1,
          yoyo: true,
          repeatRefresh: true,
          delay: i * 0.4,
        });
      });
      gsap.to('.auth-ambient', {
        scale: 1.15,
        opacity: '+=0.1',
        duration: 6,
        ease: 'sine.inOut',
        repeat: -1,
        yoyo: true,
        stagger: 1.5,
      });
      gsap.to('.auth-logo', {
        y: -6,
        duration: 2.4,
        ease: 'sine.inOut',
        repeat: -1,
        yoyo: true,
        delay: 1.4,
      });

      if (!hasFinePointer()) {
        return;
      }

      // Tilt follows the pointer across the page; the spotlight follows it
      // inside the branding panel.
      const tiltX = gsap.quickTo(card, 'rotationX', {
        duration: 0.8,
        ease: 'power3.out',
      });
      const tiltY = gsap.quickTo(card, 'rotationY', {
        duration: 0.8,
        ease: 'power3.out',
      });
      gsap.set(card, { transformPerspective: 1400 });

      const brand = page.querySelector<HTMLElement>('.auth-brand');
      const spot = page.querySelector<HTMLElement>('.auth-spotlight');
      const spotX = spot && gsap.quickTo(spot, 'x', { duration: 0.5 });
      const spotY = spot && gsap.quickTo(spot, 'y', { duration: 0.5 });

      const onMove = (e: PointerEvent) => {
        const nx = e.clientX / window.innerWidth - 0.5;
        const ny = e.clientY / window.innerHeight - 0.5;
        tiltY(nx * 5);
        tiltX(-ny * 4);

        if (brand && spot && spotX && spotY) {
          const r = brand.getBoundingClientRect();
          const inside =
            e.clientX >= r.left &&
            e.clientX <= r.right &&
            e.clientY >= r.top &&
            e.clientY <= r.bottom;
          gsap.to(spot, {
            opacity: inside ? 1 : 0,
            duration: 0.4,
            overwrite: 'auto',
          });
          spotX(e.clientX - r.left);
          spotY(e.clientY - r.top);
        }
      };
      const onLeave = () => {
        tiltX(0);
        tiltY(0);
      };

      window.addEventListener('pointermove', onMove);
      document.addEventListener('pointerleave', onLeave);
      return () => {
        window.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerleave', onLeave);
      };
    },
    { scope: pageRef },
  );

  // Every form switch: reveal its parts one after another.
  const isFirstForm = useRef(true);
  useMotion(
    (stage) => {
      const parts = stage.querySelectorAll(
        ':scope > * > *:not(form):not(.animate-fade-in), :scope form > *:not(.animate-fade-in)',
      );
      gsap.from(parts, {
        y: 22,
        opacity: 0,
        filter: 'blur(6px)',
        stagger: 0.055,
        duration: 0.65,
        ease: 'power4.out',
        delay: isFirstForm.current ? 0.55 : 0,
        clearProps: 'transform,opacity,filter',
      });
      isFirstForm.current = false;
    },
    { scope: stageRef, dependencies: [formKey], revertOnUpdate: true },
  );

  // A new error shakes the card. Not wrapped in useMotion: the shake is
  // feedback, but reduced-motion users get none.
  useGSAP(
    () => {
      const card = cardRef.current;
      if (!authError || !card || prefersReducedMotion()) {
        return;
      }
      gsap.fromTo(
        card,
        { x: 0 },
        {
          keyframes: { x: [0, -12, 10, -7, 5, -2, 0] },
          duration: 0.5,
          ease: 'power2.out',
        },
      );
    },
    { dependencies: [authError] },
  );
}
