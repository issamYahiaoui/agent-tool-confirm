'use client';

import { useEffect, useState } from 'react';
import { THEME_KEY } from '@/lib/theme';

/** Dark is the default; this switches to light and back, and remembers the choice. */
export function ThemeButton() {
  const [light, setLight] = useState(false);
  useEffect(() => setLight(document.documentElement.dataset['theme'] === 'light'), []);

  const toggle = () => {
    const next = !light;
    const root = document.documentElement;
    if (next) root.dataset['theme'] = 'light';
    else delete root.dataset['theme'];
    try {
      localStorage.setItem(THEME_KEY, next ? 'light' : 'dark');
    } catch {
      // Storage can be blocked; the switch still works for this page.
    }
    setLight(next);
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={`Switch to the ${light ? 'dark' : 'light'} theme`}
      className="inline-flex min-h-11 items-center whitespace-nowrap rounded-full px-2.5 text-sm font-medium hover:bg-surface-2 sm:px-3.5 sm:text-[15px]"
    >
      {light ? 'Dark' : 'Light'}
    </button>
  );
}
