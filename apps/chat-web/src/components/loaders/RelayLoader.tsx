import React, { useId } from 'react';

/**
 * RelayFlow's loader: a chat bubble whose outline is traced by a short
 * gradient streak while three "typing" dots rise in turn inside it, a
 * message being written. Styles: "Loaders" in global.css. Under reduced
 * motion it holds still.
 *
 * tone="accent" uses the accent gradient (on panels and pages);
 * tone="current" draws everything in currentColor (inside filled buttons).
 */
export type RelayLoaderSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_PX: Record<RelayLoaderSize, number> = {
  xs: 18,
  sm: 24,
  md: 36,
  lg: 52,
  xl: 72,
};

const BUBBLE =
  'M17 9h14a9 9 0 0 1 9 9v6a9 9 0 0 1-9 9H21l-7 6.5V32.6A9 9 0 0 1 8 24v-6a9 9 0 0 1 9-9z';

export function RelayLoader({
  size = 'md',
  tone = 'accent',
  label = 'Loading',
  className = '',
}: {
  size?: RelayLoaderSize;
  tone?: 'accent' | 'current';
  /** Read by screen readers; pass null when a visible label sits beside it. */
  label?: string | null;
  className?: string;
}): React.JSX.Element {
  const gradientId = `rf-relay-${useId().replace(/:/g, '')}`;
  const px = SIZE_PX[size];
  const paint = tone === 'accent' ? `url(#${gradientId})` : 'currentColor';
  // The faint track uses currentColor: muted by default, unless the caller
  // sets a text colour (or tone="current" inherits the button's).
  const color =
    tone === 'accent' && !/(^|\s)text-/.test(className)
      ? 'text-theme-muted'
      : '';

  return (
    <span
      role={label ? 'status' : undefined}
      aria-label={label ?? undefined}
      aria-hidden={label ? undefined : true}
      className={`rf-relay inline-grid place-items-center shrink-0 align-middle ${color} ${className}`}
      style={{ width: px, height: px }}
    >
      <svg viewBox="0 0 48 48" width={px} height={px} fill="none">
        {tone === 'accent' && (
          <defs>
            <linearGradient id={gradientId} x1="6" y1="8" x2="42" y2="40">
              <stop offset="0" stopColor="var(--accent-primary)" />
              <stop offset="1" stopColor="var(--accent-secondary)" />
            </linearGradient>
          </defs>
        )}
        <path
          d={BUBBLE}
          stroke="currentColor"
          strokeOpacity={tone === 'accent' ? 0.14 : 0.28}
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
        <path
          className="rf-relay-trace"
          d={BUBBLE}
          pathLength={100}
          stroke={paint}
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="24 76"
        />
        {[17, 24, 31].map((cx) => (
          <circle
            key={cx}
            className="rf-relay-dot"
            cx={cx}
            cy="21"
            r="2.6"
            fill={paint}
          />
        ))}
      </svg>
    </span>
  );
}
