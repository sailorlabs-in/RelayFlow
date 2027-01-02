import Link from 'next/link';
import React from 'react';

import { LINKS } from '../copy';
import { RelayPoint } from '../parts/ChatParts';
import { HeroChat } from '../scenes/HeroChat';

export function HeroSection(): React.JSX.Element {
  return (
    <section className="relative pt-28 pb-20 lg:flex lg:min-h-[min(100svh,60rem)] lg:items-center lg:pt-24 lg:pb-16">
      <div className="lp-wrap grid items-center gap-14 lg:grid-cols-[minmax(0,6fr)_minmax(0,7fr)] lg:gap-10">
        <div className="lp-hero-copy">
          <h1 className="lp-title lp-title-xl">
            One place for all your people
          </h1>
          <p className="lp-lede mt-6 lg:mt-8">
            RelayFlow is a chat app for friends, communities and small teams,
            with messages, groups and calls together.
          </p>
          <div className="mt-8 flex flex-wrap gap-3 lg:mt-10">
            <Link
              prefetch={false}
              href={LINKS.signUp}
              className="lp-btn lp-btn-main"
            >
              Create account
            </Link>
            <a href="#features" className="lp-btn lp-btn-quiet">
              See how it works
            </a>
          </div>
        </div>
        <div className="lp-hero-window min-w-0">
          <HeroChat />
        </div>
      </div>
      <RelayPoint className="bottom-12 left-[88%] lg:left-[72%]" />
    </section>
  );
}
