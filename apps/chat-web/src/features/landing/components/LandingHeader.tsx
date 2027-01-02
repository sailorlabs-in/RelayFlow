'use client';

import Link from 'next/link';
import React, { useEffect, useRef, useState } from 'react';

import { IconX } from '@/components/Icons';
import { ThemeSwitcher } from '@/components/ThemeSwitcher';

import { LINKS, SECTION_LINKS } from '../copy';
import { useThemeMode } from '../hooks/useThemeMode';
import { Logo } from '../parts/Logo';

export function LandingHeader(): React.JSX.Element {
  const [isCompact, setIsCompact] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const { mode, choose } = useThemeMode();
  const headerRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const update = () => setIsCompact(window.scrollY > 24);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  useEffect(() => {
    if (!isMenuOpen) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!headerRef.current?.contains(event.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [isMenuOpen]);

  const closeMenu = () => setIsMenuOpen(false);

  return (
    <header
      ref={headerRef}
      className="lp-header"
      data-compact={isCompact || isMenuOpen || undefined}
    >
      <span aria-hidden className="lp-header-glass" />
      <div className="lp-header-row lp-wrap flex items-center gap-2">
        <Link
          href="/"
          className="flex min-h-11 items-center gap-2.5 rounded-xl text-[1.1875rem] font-semibold tracking-tight text-(--text-primary) no-underline"
        >
          <Logo className="h-9 w-9" />
          <span className="max-[359px]:sr-only">RelayFlow</span>
        </Link>

        <nav aria-label="Main" className="mx-auto hidden lg:block">
          <ul className="m-0 flex list-none gap-1 p-0">
            {SECTION_LINKS.map(({ href, label }) => (
              <li key={href}>
                <a href={href} className="lp-nav-link">
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="ml-auto flex items-center gap-1.5 lg:ml-0">
          <div className="mr-1 hidden lg:block">
            <ThemeSwitcher theme={mode} onChange={choose} />
          </div>
          <Link
            prefetch={false}
            href={LINKS.signIn}
            className="lp-nav-link max-sm:hidden"
          >
            Sign in
          </Link>
          <Link
            prefetch={false}
            href={LINKS.signUp}
            className="lp-btn lp-btn-main lp-btn-sm"
          >
            Create account
          </Link>
          <button
            ref={menuButtonRef}
            type="button"
            className="lp-icon-btn lg:hidden"
            aria-expanded={isMenuOpen}
            aria-controls="landing-menu"
            aria-label="Menu"
            onClick={() => setIsMenuOpen((open) => !open)}
          >
            {isMenuOpen ? (
              <IconX size={20} />
            ) : (
              <svg
                aria-hidden
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                className="h-5.5 w-5.5"
              >
                <path d="M4 8h16M4 16h16" />
              </svg>
            )}
          </button>
        </div>
      </div>

      <nav
        id="landing-menu"
        aria-label="Menu"
        hidden={!isMenuOpen}
        className="lp-menu lg:hidden"
      >
        <ul className="m-0 flex list-none flex-col p-0">
          {SECTION_LINKS.map(({ href, label }) => (
            <li key={href}>
              <a href={href} className="lp-nav-link w-full" onClick={closeMenu}>
                {label}
              </a>
            </li>
          ))}
          <li className="lp-rule mt-2 flex items-center justify-between border-t pt-2 pb-1 pl-3.5 text-[0.9375rem] font-medium">
            Appearance
            <ThemeSwitcher theme={mode} onChange={choose} />
          </li>
          <li>
            <Link
              prefetch={false}
              href={LINKS.signIn}
              className="lp-nav-link w-full"
            >
              Sign in
            </Link>
          </li>
        </ul>
      </nav>
    </header>
  );
}
