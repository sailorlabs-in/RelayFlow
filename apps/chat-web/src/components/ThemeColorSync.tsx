'use client';

import { useEffect } from 'react';

/**
 * Keeps the browser chrome and the installed PWA's status bar the same color
 * as the app background. The theme is switched through attributes on <html>
 * (light/dark/system plus colour schemas), not only the OS setting, so the
 * static theme-color tags cannot follow it on their own.
 */
export function ThemeColorSync(): null {
  useEffect(() => {
    const html = document.documentElement;
    const media = window.matchMedia('(prefers-color-scheme: dark)');

    const apply = () => {
      const color = getComputedStyle(html)
        .getPropertyValue('--bg-primary')
        .trim();
      if (!color) {
        return;
      }
      const tags = document.querySelectorAll<HTMLMetaElement>(
        'meta[name="theme-color"]',
      );
      if (tags.length === 0) {
        const tag = document.createElement('meta');
        tag.name = 'theme-color';
        document.head.appendChild(tag);
        tag.content = color;
        return;
      }
      tags.forEach((tag) => {
        tag.content = color;
      });
    };

    apply();
    const observer = new MutationObserver(apply);
    observer.observe(html, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-theme-schema', 'style', 'class'],
    });
    media.addEventListener('change', apply);
    return () => {
      observer.disconnect();
      media.removeEventListener('change', apply);
    };
  }, []);

  return null;
}
