export const phases = {
  pre: { label: 'Pre-Løckdøwn', tone: 'neutral' },
  survivor: { label: 'Survivor Løckdøwn', tone: 'survivor', message: 'Escape B can be opened once all generators are online.' },
  killer: { label: 'Killer Løckdøwn', tone: 'killer', message: 'Escape A is the only extraction point.' },
};

export function formatTime(ms) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

export function elapsed(ms) {
  return formatTime(Math.floor(ms / 1000) * 1000);
}

export function matchTime(view, now) {
  const clock = view.clock;
  const ended = view.phase === 'finished';
  const warning = !ended && clock.lockoutAt != null && clock.lockoutAt - now <= 60_000;
  const phase = ended ? { label: view.finishReason === 'lockout' ? 'Løckøut' : 'Match complete',
    tone: view.finishReason === 'lockout' ? 'killer' : 'neutral' } : phases[view.status];
  const secondary = ended ? null : clock.lockoutAt ? ['Escape window', clock.lockoutAt] :
    clock.graceAt ? ['Identification window', clock.graceAt] : null;
  return { phase, warning, secondary, main: elapsed((ended ? view.finishedAt ?? clock.now : now) - clock.startedAt) };
}

export function healthDisplay(me) {
  const { recovery, lastChance } = me.hud;
  if (me.escaped) return { label: 'Escaped', tone: 'success', detail: 'You cleared Full Tilt HQ.' };
  if (me.dead) {
    if (recovery?.state === 'reviving') return { label: 'Reviving', tone: 'success', detail: 'Afterhours recovery is in progress.' };
    if (recovery?.state === 'revivable') return { label: 'Revivable', tone: 'danger',
      detail: 'An ally can use a Health Pack at powered Afterhours.' };
    if (recovery?.state === 'knocked-out') return { label: 'Knocked out', tone: 'danger', detail: 'Afterhours needs power to revive you.' };
    return { label: 'Dead', tone: 'danger', detail: recovery?.afterhours === 'closed' ?
      'Afterhours recovery is closed.' : 'You are out of this match.' };
  }
  if (me.downed) return { label: 'Down', tone: 'danger', detail: 'Rescue needed. Crawl or call for help.' };
  if (lastChance) return { label: 'Last chance', tone: 'warning', detail: 'Your next death is permanent.' };
  if (me.hp < me.maxHP) return { label: 'Injured', tone: 'warning' };
  return { label: 'Healthy', tone: 'success' };
}

export function costText(cost) {
  if (!cost) return '';
  if (cost.description) return cost.description;
  return cost.amount ? `${cost.amount} ${cost.resource}${cost.timing ? ' ' + cost.timing : ''}` : 'Free';
}

export const itemDetails = {
  tiltJuice: { label: 'Tilt Juice', icon: '∿', description: 'Refills movement to your current maximum. Bad decisions require energy.' },
  healthPack: { label: 'Health Pack', icon: '✚', description: 'Restore 1 HP to an eligible nearby player. A Survivor can also revive an ally at powered Afterhours.' },
  flashlight: { label: 'Flashlight', icon: '◈', description: 'Switch to a directional beam. Aim it from your contextual actions.' },
  lockpick: { label: 'Lockpick', icon: '⌁', description: 'Shorten an emergency release at an eligible closed gate.' },
  walkie: { label: 'Walkie', icon: '◖', description: 'Talk to players carrying a Walkie.' },
  notepad: { label: 'Notepad', icon: '▤', description: 'Leave a note that nearby players can read.' },
};
export const symbols = { hp: '✚', mp: '↟', ap: '◆', restricted: '♠', power: 'ϟ', clue: '▤',
  terminal: '▣', extraction: '⇥', tunnel: '⌄', communication: '◖', passive: '◇', signature: '✦', exclusive: '♠',
  attack: '⊕', lock: '⊠', status: '◉', stunned: '✧', crippled: '↯', exhausted: '◌',
  tracked: '⊙', blinded: '◒', silenced: '⊘', protected: '⬡' };
export const primaryActions = ['escape', 'cancel', 'transition', 'generator', 'extract', 'manual',
  'revive', 'yell', 'stop', 'gate', 'pickup', 'intel', 'search', 'sabotage', 'trap'];
