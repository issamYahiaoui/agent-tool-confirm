'use client';

import { useEffect, useState } from 'react';
import { THEME_KEY } from '@/lib/theme';

/**
 * The shared theme switch: an icon and no text, a sun in the dark theme and a moon in the light one
 * (drawn by ink.css). Dark is the default; pressing it switches to light and back, and the choice is
 * remembered.
 */
export function ThemeButton() {
  const [light, setLight] = useState(false);
  useEffect(() => setLight(document.documentElement.dataset['theme'] === 'light'), []);

  const toggle = () => {
    const next = light ? 'dark' : 'light';
    document.documentElement.dataset['theme'] = next;
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // Storage can be blocked; the switch still works for this page.
    }
    setLight(!light);
  };

  return (
    <button
      className="theme"
      type="button"
      aria-label="Light theme"
      title="Light theme"
      aria-pressed={light}
      onClick={toggle}
    />
  );
}
