import React from 'react';

import { RelayLoader } from './RelayLoader';

/**
 * Full-area loader for pages and screens that have nothing to show yet: the
 * relay bubble over a slow ripple, with an optional caption. Fills its
 * parent; with `fullscreen` it covers the viewport on the app background.
 */
export function PageLoader({
  caption,
  fullscreen = false,
}: {
  caption?: string;
  fullscreen?: boolean;
}): React.JSX.Element {
  return (
    <div
      role="status"
      aria-label={caption ?? 'Loading'}
      className={`flex flex-col items-center justify-center gap-5 text-theme-muted ${
        fullscreen ? 'h-dvh w-screen bg-theme-primary' : 'h-full w-full py-16'
      }`}
    >
      <span className="rf-page-loader relative grid place-items-center">
        <span aria-hidden className="rf-page-loader-ripple" />
        <span
          aria-hidden
          className="rf-page-loader-ripple rf-page-loader-ripple--late"
        />
        <RelayLoader size="xl" label={null} />
      </span>
      {caption && (
        <p className="rf-page-loader-caption m-0 text-[13.5px] font-medium tracking-wide">
          {caption}
        </p>
      )}
    </div>
  );
}
