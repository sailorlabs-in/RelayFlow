import React from 'react';

import { ClosingBubble } from '../scenes/ClosingBubble';

export function ClosingSection(): React.JSX.Element {
  return (
    <section className="relative py-24 lg:py-36">
      <div className="lp-wrap flex justify-center">
        <ClosingBubble />
      </div>
    </section>
  );
}
