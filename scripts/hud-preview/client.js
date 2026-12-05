import { Board } from '/board.js';
import { createLockdownHUD } from '/lockdown-hud.js';
import { option } from './__hud-options.js';

const mount = document.querySelector('#lab-mount');
const select = document.querySelector('#lab-state');
const query = new URLSearchParams(location.search);
select.append(...option.map(name => Object.assign(document.createElement('option'), { value: name, textContent: name })));
select.value = option.includes(query.get('state')) ? query.get('state') : option[0];
document.querySelector('#lab-control').hidden = query.has('capture');

let hud, board, snapshot, receivedAt;
async function load(state) {
  const response = await fetch('/__hud-state?state=' + encodeURIComponent(state));
  record(await response.json(), true);
}
function record(view, reset = false) {
  if (reset || !hud || snapshot.me.floor !== view.me.floor) {
    hud?.disconnect();
    board?.disconnect();
    board = new Board(view, target => send('move', { target }));
    hud = createLockdownHUD(board, { send, navigation: [], returnHome: () => load(select.value) });
    mount.replaceChildren(hud.root);
  }
  snapshot = view;
  receivedAt = performance.now();
  board.update(view);
  hud.update(view);
  hud.tick(view.clock.now);
}
async function send(action, detail) {
  const response = await fetch('/__hud-state', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...detail }) });
  if (!response.ok) return false;
  record(await response.json());
  return true;
}
select.addEventListener('change', () => load(select.value));
window.setInterval(() => {
  if (snapshot) hud.tick(snapshot.clock.now + performance.now() - receivedAt);
}, 150);
await load(select.value);
