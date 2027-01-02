import React from 'react';

import { AlertStack } from '../scenes/AlertStack';

export function NotificationsSection(): React.JSX.Element {
  return (
    <section className="relative flex flex-col gap-8">
      <AlertStack />
      <div>
        <h2 className="lp-title lp-title-md">Alerts that don&apos;t pile up</h2>
        <p className="lp-text mt-4">
          While you&apos;re away, each conversation keeps to one notification.
          Mentions stay separate, so you won&apos;t miss them.
        </p>
        <p className="lp-text mt-3">
          For each group, get all messages, mentions only, or none. Need quiet?
          Pause alerts for 1, 8 or 24 hours.
        </p>
      </div>
    </section>
  );
}
