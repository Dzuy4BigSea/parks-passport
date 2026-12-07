// Moves focus to a server-rendered announcement (new badge, level-up, stamp result) so screen
// readers read it: live regions that exist at page load usually aren't announced.
import { onPage } from './page.js';

// Late: after the page's own setup, so a celebration that opens over the page sees focus where it was.
onPage(() => {
  const el = document.querySelector('[data-announce]');
  if (el) el.focus({ preventScroll: false });
}, { late: true });
