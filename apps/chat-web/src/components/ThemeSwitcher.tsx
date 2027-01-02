import React from 'react';

import { IconSun, IconMoon, IconMonitor } from './Icons';

export type Theme = 'dark' | 'light' | 'system';

interface ThemeSwitcherProps {
  /** null while the saved mode is not known yet: nothing is highlighted */
  theme: Theme | null;
  onChange: (t: Theme) => void;
}

export function ThemeSwitcher({
  theme,
  onChange,
}: ThemeSwitcherProps): React.JSX.Element {
  const options: { value: Theme; icon: React.ReactNode; label: string }[] = [
    { value: 'light', icon: <IconSun />, label: 'Light mode' },
    { value: 'dark', icon: <IconMoon />, label: 'Dark mode' },
    { value: 'system', icon: <IconMonitor />, label: 'System mode' },
  ];

  return (
    <div className="theme-switcher" role="group" aria-label="Theme selector">
      {options.map(({ value, icon, label }) => (
        <button
          key={value}
          type="button"
          data-mode={value}
          title={label}
          aria-pressed={theme === value}
          onClick={() => onChange(value)}
          // Whole class names: Tailwind cannot find `theme-btn${...}`
          className={
            theme === value ? 'theme-btn theme-btn-active' : 'theme-btn'
          }
          style={
            theme === value
              ? {
                  background: 'var(--theme-btn-active)',
                  color: 'var(--theme-btn-active-text)',
                }
              : {}
          }
          onMouseEnter={(e) => {
            if (theme !== value) {
              (e.currentTarget as HTMLButtonElement).style.background =
                'var(--theme-btn-hover)';
            }
          }}
          onMouseLeave={(e) => {
            if (theme !== value) {
              (e.currentTarget as HTMLButtonElement).style.background =
                'transparent';
            }
          }}
        >
          {icon}
        </button>
      ))}
    </div>
  );
}
