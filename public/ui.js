export const $ = selector => document.querySelector(selector);

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (typeof value === 'boolean') node.toggleAttribute(key, value);
    else node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child != null) node.append(child);
  }
  return node;
}

export function button(text, onclick, className = 'button', disabled = false) {
  return el('button', { type: 'button', class: className, onclick, disabled }, text);
}

export function submit(text, disabled = false) {
  return el('button', { type: 'submit', class: 'button primary', disabled }, text);
}

export function labeledSelect(text, name, options, value) {
  const select = el('select', { name, required: true, 'aria-label': text }, el('option', { value: '' }, 'Select ' + text.toLowerCase()));
  for (const [key, label] of options) select.append(el('option', { value: key }, label));
  if (value) select.value = value;
  return el('label', { class: 'field' }, text, select);
}

export const roomNames = {
  vault: 'The Vault', control: 'Control Room', high: 'High Roller Room', after: 'Afterhours',
  casino: 'Casino Floor', kitchen: 'Kitchen', workshop: 'Workshop', office: 'Back Office', back: 'Back Room',
};

// Existing room records store the original role and may include older system messages.
export const roleLabel = role => role === 'Survivor' ? 'Degen' : role;
export const systemFeedback = text => text?.replace(/\bSurvivor(s?)\b/g, 'Degen$1');
