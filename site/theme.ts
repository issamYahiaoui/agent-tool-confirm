// Theme switch for every page of the site. Dark is the default whatever the system prefers; the
// button in the header switches to light, and the choice is kept in localStorage. Loaded as a
// classic script in <head> so a saved light theme applies before the first paint.
const KEY = 'countersign-theme';
const root = document.documentElement;

function saved(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function save(theme: 'light' | 'dark'): void {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // Storage can be blocked; the switch still works for this page.
  }
}

function label(button: HTMLElement): void {
  const next = root.dataset['theme'] === 'light' ? 'dark' : 'light';
  button.textContent = next === 'light' ? 'Light' : 'Dark';
  button.setAttribute('aria-label', `Switch to the ${next} theme`);
}

if (saved() === 'light') root.dataset['theme'] = 'light';

document.addEventListener('DOMContentLoaded', () => {
  const button = document.getElementById('theme');
  if (!button) return;
  label(button);
  button.addEventListener('click', () => {
    if (root.dataset['theme'] === 'light') {
      delete root.dataset['theme'];
      save('dark');
    } else {
      root.dataset['theme'] = 'light';
      save('light');
    }
    label(button);
  });
});
