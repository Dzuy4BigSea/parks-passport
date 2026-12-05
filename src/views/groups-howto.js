// "What you can do with groups" (SPEC Flow 23): the short how-to a new Troop Leader sees in the
// badge reveal, on the Groups page and (in its own words) in the "You can start groups" email.
import { html } from './html.js';

export const GROUP_STEPS = [
  ['Start one', 'for your gym, run club, class or crew. Give it a name and an emoji.'],
  ['Bring people in:', 'invite your Park Pals from the group page, or share its code or link.'],
  ['Set a goal together,', 'like 25 parks this month, and everyone earns the team badge.'],
];
export const GROUP_PRIVACY_SHORT = 'Members see names and counts, never locations, photos or visits.';

/** The steps as a list, with an optional "Start a group" button. */
export function groupsHowTo({ cta = true, headingId = '' } = {}) {
  return html`<ol class="howto-steps"${headingId ? html` aria-labelledby="${headingId}"` : ''}>
  ${GROUP_STEPS.map(([lead, rest]) => html`<li><strong>${lead}</strong> ${rest}</li>`)}
</ol>
<p class="hint">${GROUP_PRIVACY_SHORT}</p>
${cta ? html`<p class="howto-cta"><a class="btn btn-pop" href="/groups#start-h">Start a group</a></p>` : ''}`;
}
