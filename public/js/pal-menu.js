// The "⋯" menus on Pals (<details class="pal-menu">). They work without JS; this makes them tidy:
// one open at a time, Escape or a click outside closes it (Escape returns focus to its button),
// and an opened menu scrolls clear of the bottom nav and the mascot (see .pal-menu-panel).
import { onPage, on } from './page.js';

onPage(() => {
  const menus = [...document.querySelectorAll('details.pal-menu')];
  if (!menus.length) return;
  const close = (menu, focus = false) => {
    menu.open = false;
    if (focus) menu.querySelector('summary')?.focus();
  };

  for (const menu of menus) {
    menu.addEventListener('toggle', () => {
      if (!menu.open) return;
      for (const other of menus) if (other !== menu && other.open) close(other);
      menu.querySelector('.pal-menu-panel')?.scrollIntoView({ block: 'nearest' });
    });
  }

  on(document, 'keydown', (e) => {
    if (e.key !== 'Escape') return;
    const open = menus.find((m) => m.open);
    if (open) close(open, open.contains(document.activeElement));
  });

  on(document, 'click', (e) => {
    for (const menu of menus) if (menu.open && !menu.contains(e.target)) close(menu);
  });
});
