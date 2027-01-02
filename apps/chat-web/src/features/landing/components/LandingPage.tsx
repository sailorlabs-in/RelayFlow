import React from 'react';

import '../landing.css';
import { RelayLine } from '../scenes/RelayLine';

import { CallsSection } from './CallsSection';
import { ClosingSection } from './ClosingSection';
import { DevicesSection } from './DevicesSection';
import { FriendsSection } from './FriendsSection';
import { GroupsSection } from './GroupsSection';
import { HeroSection } from './HeroSection';
import { LandingFooter } from './LandingFooter';
import { LandingHeader } from './LandingHeader';
import { MessagingSection } from './MessagingSection';
import { NotificationsSection } from './NotificationsSection';
import { PrivacySection } from './PrivacySection';
import { ThemesSection } from './ThemesSection';

/**
 * What signed-out visitors see at `/`. The sections render on the server; only
 * the scenes inside them (../scenes) run in the browser.
 */
export function LandingPage(): React.JSX.Element {
  return (
    <div data-landing>
      <a
        href="#content"
        className="lp-btn lp-btn-main lp-btn-sm sr-only focus-visible:not-sr-only focus-visible:fixed! focus-visible:top-3 focus-visible:left-3 focus-visible:z-50"
      >
        Skip to content
      </a>
      <LandingHeader />
      <main id="content" className="lp-main">
        <span aria-hidden className="lp-hero-glow" />
        <RelayLine />
        <HeroSection />
        <MessagingSection />
        <GroupsSection />
        <CallsSection />
        {/* Two small topics share one uneven band */}
        <div className="lp-wrap relative grid gap-20 py-24 lg:grid-cols-[7fr_5fr] lg:gap-24 lg:py-36">
          <FriendsSection />
          <NotificationsSection />
        </div>
        <ThemesSection />
        <PrivacySection />
        <DevicesSection />
        <ClosingSection />
      </main>
      <LandingFooter />
    </div>
  );
}
