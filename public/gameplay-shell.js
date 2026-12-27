import { suspects } from './characters.js';
import { button, el, roleLabel } from './ui.js';

function disclosure(title, contents, className) {
  return el('details', { class: className },
    el('summary', { class: 'button' }, title), el('section', { class: 'game-sheet' }, contents));
}

export function gameplayShell(board, dossier, actions, navigation) {
  const mode = el('h1', { class: 'screen-reader-only' });
  const top = el('header', { class: 'game-hud', 'aria-label': 'Match status' });
  const portraits = el('div', { class: 'game-portraits', 'aria-label': 'Players' });
  const match = el('div', { class: 'game-clock' });
  const turn = el('time', { class: 'timer', 'data-countdown': true });
  const identity = el('div', { class: 'game-identity' });
  const secondary = disclosure('Case files', dossier, 'game-dossier');
  top.append(mode, el('div', { class: 'game-signature' }, el('b', { 'aria-hidden': 'true' }, '♠'),
    el('span', {}, 'Full Tilt HQ')), match, turn, portraits);
  const menu = disclosure('Menu', el('div', { class: 'game-menu-items' }, navigation), 'game-menu');
  const tools = el('nav', { class: 'game-utilities', 'aria-label': 'Match panels' }, secondary, menu);
  const root = el('div', { class: 'gameplay-shell' }, top, board.root,
    el('footer', { class: 'game-command' }, identity, actions, tools));
  root.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return;
    const panel = root.querySelector('details.game-dossier[open],details.game-menu[open],details.game-context[open]');
    if (panel) {
      panel.open = false;
      panel.querySelector('summary').focus();
    }
  });
  root.addEventListener('toggle', event => {
    if (!event.target.open || !event.target.matches('.game-dossier,.game-menu,.game-context')) return;
    for (const panel of root.querySelectorAll('.game-dossier[open],.game-menu[open],.game-context[open]')) {
      if (panel !== event.target) panel.open = false;
    }
  }, true);
  return { root, mode, portraits, match, turn, identity, secondary };
}

export function updateGameplayShell(shell, view, displayedUser, room) {
  const active = view.active === view.me.id;
  const concurrent = view.rulesVersion === 3;
  const turnText = concurrent && view.phase === 'playing' ?
    ({ pre: 'Pre-Lockdown', survivor: 'Degen advantage', killer: 'Killer advantage' })[view.status] : view.phase === 'turn' ? active ? 'Your turn' :
    view.active ? displayedUser(view.active) + '’s turn' : 'Waiting' :
    ({ discussion: 'Discussion', testimony: 'Testimony', voting: 'Voting',
      reveal: 'Reveal ceremony', finished: 'Match complete' })[view.phase] ?? view.phase;
  const global = concurrent ? `Power ${(view.lights?.powered.length ?? 0) * 25}% · ${view.me.floor}` : view.power ? `Power ${view.power.percent}%` :
    `Doors ${view.routing ?? 'A'}${view.lights ? ' · Flood Lights active' : ''}`;
  shell.mode.textContent = view.mode === 'lockdown' ? 'Lockdown' : 'The investigation';
  shell.match.replaceChildren(
    el('h2', {}, turnText),
    el('span', {}, view.round != null ? `Round ${view.round} · ${global}` : global));
  shell.turn.hidden = !view.deadline;

  const me = view.me;
  const health = concurrent ? (me.status === 'active' ? `${me.hp}/${me.maxHP} HP` : me.status) : me.status === 'downed' ? `Downed · ${me.downedRemaining} left` :
    me.status === 'dead' || me.status === 'escaped' ? me.status :
      me.hp != null ? `${me.hp}/${me.maxHp} HP` : null;
  const movement = active && (me.remaining ?? me.die)
    ? `${me.remaining ?? me.die} move` : null;
  shell.identity.replaceChildren(el('strong', {}, me.character),
    el('span', { title: room ?? 'Corridor' }, [roleLabel(me.role), health, movement].filter(Boolean).join(' · ')),
    concurrent && me.downed ? el('time', { 'data-concurrent-downed': true, class: 'muted' }) : null);
  shell.secondary.querySelector('summary').textContent = concurrent || view.power ? 'Objectives' : 'Case files';

  const key = JSON.stringify([view.active, view.revealedKiller, view.players.map(({ id, character, name, bot }) => [id, character, name, bot])]);
  if (key === shell.portraitKey) return;
  shell.portraitKey = key;
  shell.portraits.replaceChildren(...view.players.map(player => {
    const character = suspects.find(suspect => suspect.name === player.character);
    return el('span', { class: 'game-portrait' + (view.active === player.id ? ' current' : '') +
        (view.revealedKiller === player.id ? ' identified-killer' : ''),
      'aria-label': displayedUser(player.id), title: displayedUser(player.id) + (view.revealedKiller === player.id ? ' · Killer' : '') },
      character ? el('img', { src: character.cover, alt: '' }) : displayedUser(player.id).slice(0, 1));
  }));
}

export function layoutGameActions(content, previous) {
  const turnActions = content.find(node => node.classList.contains('turn-actions'));
  const heading = content.find(node => node.classList.contains('panel-heading'));
  const quick = [];
  const more = [];
  const finish = [];
  const priority = ['escape','operateGenerator','activatePower','leaveGenerator','crawl','yell'];
  const commands = [...(turnActions?.querySelectorAll(':scope > button[data-command]') ?? [])];
  const primary = priority.map(option => commands.find(node => node.dataset.command === option)).find(Boolean) ?? commands[0];
  let optional = !primary;

  for (const node of turnActions?.children ?? []) {
    if (node.matches('button')) {
      if (node.textContent === 'End turn') finish.push(node);
      else if (node.classList.contains('primary') || node === primary) quick.push(node);
      else if (optional) {
        quick.push(node);
        optional = false;
      }
      else more.push(node);
    } else if (node.matches('.move-form,.resource-summary')) quick.push(node);
    else if (node.matches('.die-result,.movement-die')) {
      node.classList.add('game-die-result');
      quick.push(node);
    } else more.push(node);
  }
  const statuses = content.filter(node => node.matches('.private-feedback,.generator-status'));
  const status = statuses.length ? el('div', { class: 'game-feedback' }, statuses) : null;
  const related = content.filter(node => node !== turnActions && node !== heading && !statuses.includes(node));
  const title = heading?.querySelector('h2')?.textContent ?? 'Match actions';
  const waiting = !turnActions && !['Discussion', 'Voting', 'Testimony', 'The Reveal Ceremony',
    'Lockdown ended'].includes(title) && !related.some(node => node.classList.contains('solution'));
  heading?.querySelector('.timer')?.remove();
  const detail = disclosure(!turnActions && !waiting ? title : 'Actions',
    el('div', { class: 'game-context-content' },
      !turnActions && !waiting && !['Discussion','Voting','Testimony'].includes(title) ? heading : null, more, related), 'game-context');
  detail.open = previous?.open ?? (!turnActions && !waiting);
  if (!turnActions && !waiting && previous?.querySelector('summary').textContent === 'Actions') detail.open = true;
  const quickRow = el('div', { class: 'game-quick-actions' }, quick, finish,
    !quick.length && waiting ? el('span', { class: 'muted' }, title) : null);
  return [quickRow, detail, status];
}
