// Dark is the default for every visitor, whatever the system prefers. ink.js runs the switch in the
// header and keeps the choice in localStorage.theme; this classic script in <head> applies a saved
// light theme before the first paint, so the page never flashes dark first.
try {
  if (localStorage.getItem('theme') === 'light') document.documentElement.dataset['theme'] = 'light';
} catch {
  // Storage can be blocked; the page stays dark and the switch still works.
}
