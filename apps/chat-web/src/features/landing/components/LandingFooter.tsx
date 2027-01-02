import Link from 'next/link';
import React from 'react';

import { LINKS } from '../copy';
import { Logo } from '../parts/Logo';

export function LandingFooter(): React.JSX.Element {
  return (
    <footer className="lp-rule relative border-t">
      <div className="lp-wrap flex flex-col gap-6 py-10 sm:flex-row sm:items-center sm:justify-between">
        <span className="flex items-center gap-2.5 text-[1.0625rem] font-semibold">
          <Logo className="h-8 w-8" />
          RelayFlow
        </span>
        <nav aria-label="Footer">
          <ul className="m-0 -mx-3.5 flex list-none flex-wrap p-0">
            <li>
              <Link
                prefetch={false}
                href={LINKS.signIn}
                className="lp-nav-link"
              >
                Sign in
              </Link>
            </li>
            <li>
              <Link
                prefetch={false}
                href={LINKS.signUp}
                className="lp-nav-link"
              >
                Create account
              </Link>
            </li>
            <li>
              <a href={LINKS.source} className="lp-nav-link">
                Source code
              </a>
            </li>
            <li>
              <a href={LINKS.company} className="lp-nav-link">
                Made by SailorLabs
              </a>
            </li>
          </ul>
        </nav>
      </div>
    </footer>
  );
}
