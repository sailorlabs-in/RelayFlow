import React from 'react';

import { RelayPoint } from '../parts/ChatParts';
import { ThemePicker } from '../scenes/ThemePicker';

export function ThemesSection(): React.JSX.Element {
  return (
    <section id="themes" className="relative py-24 lg:py-40">
      <RelayPoint className="top-20 lp-gutter-l" />
      <ThemePicker />
      <RelayPoint className="bottom-24 lp-gutter-l" />
    </section>
  );
}
