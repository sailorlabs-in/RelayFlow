'use client';

import { useCallback, useEffect, useState } from 'react';

import type { Theme } from '@/components/ThemeSwitcher';

/**
 * Light, dark or system for the whole page; remembered, like on the sign-in
 * screen. The mode is null until the page is interactive, because the server
 * cannot know which one this browser saved.
 */
export function useThemeMode(): {
  mode: Theme | null;
  choose: (mode: Theme) => void;
} {
  const [mode, setMode] = useState<Theme | null>(null);

  useEffect(() => {
    setMode(document.documentElement.getAttribute('data-theme') as Theme);
  }, []);

  const choose = useCallback((next: Theme) => {
    document.documentElement.setAttribute('data-theme', next);
    setMode(next);
    try {
      localStorage.setItem('rf-theme', next);
    } catch {
      // Private mode: the switch still works for this visit
    }
  }, []);

  return { mode, choose };
}
