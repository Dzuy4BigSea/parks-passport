import { html } from './html.js';
import { citiesByState } from '../domain/city.js';

/**
 * <option>s for a city <select>, in an <optgroup> per state (states A–Z, cities A–Z), so a long
 * list stays easy to scan: phones show the state headings in their native picker.
 *   isSelected(city) → boolean; value(city) → the option's value (default: the city key).
 */
export const cityOptions = (cities, isSelected, { value = (c) => c.key, label = (c) => c.name } = {}) =>
  citiesByState(cities).map(({ state, cities: list }) => html`<optgroup label="${state}">${list.map((c) => html`<option value="${value(c)}"${isSelected(c) ? html` selected` : ''}>${label(c)}</option>`)}</optgroup>`);
