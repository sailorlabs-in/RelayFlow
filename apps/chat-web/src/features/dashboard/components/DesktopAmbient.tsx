import React from 'react';

/**
 * Soft colour behind the desktop shell, so the glass panels (glass-panel)
 * have something to blur and saturate. Dimmer than MobileAmbient: on a big
 * screen these fields sit behind large surfaces and would otherwise glare.
 *
 * Static and filter-free on purpose: anything moving here would make every
 * glass panel above it re-blur on every frame.
 */
export function DesktopAmbient(): React.JSX.Element {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      style={{
        background: [
          'radial-gradient(38% 46% at 6% 4%, color-mix(in srgb, var(--accent-primary) 22%, transparent), transparent 70%)',
          'radial-gradient(34% 40% at 98% 30%, color-mix(in srgb, var(--accent-secondary) 14%, transparent), transparent 70%)',
          'radial-gradient(44% 42% at 46% 104%, color-mix(in srgb, var(--accent-primary) 14%, transparent), transparent 70%)',
        ].join(', '),
      }}
    />
  );
}
