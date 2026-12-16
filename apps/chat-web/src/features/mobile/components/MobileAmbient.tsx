import React from 'react';

/**
 * Soft colour fields behind the mobile shell. Liquid glass only reads as
 * glass when there is colour behind it to blur and saturate; these supply it.
 *
 * Deliberately static and filter-free: radial gradients instead of blurred
 * blobs, and no drift. Anything moving here would make every glass surface
 * above it (tab bar, headers, cards, composer) re-blur on every frame.
 */
export function MobileAmbient(): React.JSX.Element {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 overflow-hidden -z-10"
      style={{
        background: [
          'radial-gradient(42% 30% at 12% 6%, color-mix(in srgb, var(--accent-primary) 34%, transparent), transparent 70%)',
          'radial-gradient(38% 28% at 96% 46%, color-mix(in srgb, var(--accent-secondary) 24%, transparent), transparent 70%)',
          'radial-gradient(46% 30% at 30% 98%, color-mix(in srgb, var(--accent-primary) 24%, transparent), transparent 70%)',
        ].join(', '),
      }}
    />
  );
}
