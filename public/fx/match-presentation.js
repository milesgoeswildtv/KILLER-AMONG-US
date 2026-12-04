import { cellCenter } from '../board-camera.js';

const inactive = new Set(['dead', 'escaped']);
const playable = view => (view.rulesVersion === 3 ? view.phase === 'playing' : ['turn', 'reveal'].includes(view.phase) && Boolean(view.active)) &&
  !inactive.has(view.me.status) && Boolean(view.me.position);
const position = (tile, height = .02) => {
  const [x, z] = cellCenter(tile);
  return [x, height, z];
};

const base = {
  heal: { fx: 'p06.healing', sound: 'p12.heal', length: 1.15, height: .033, opacity: .65 },
  damage: { fx: 'p06.damage', sound: 'p12.damage', length: .85, height: .48, opacity: .68 },
  searched: { fx: 'p06.activation', sound: 'p12.container_open', length: .65, height: .035, opacity: .43 },
  generator: { fx: 'p03.power_surge', sound: 'p12.generator_start', length: 1.2, height: .03, light: true, opacity: .55 },
  gate: { sound: 'p12.door_open', length: .7, height: .15 },
  hatch: { sound: 'p12.hatch_unlock', length: .9, height: .05 },
  reveal: { sound: 'p12.killer_reveal', length: 3, height: .65 },
  turn: { sound: 'p12.turn_start', length: .55, height: .05 },
};

function roomAt([x, z], rooms) {
  return Object.entries(rooms).find(([, [col, row, w, h]]) =>
    x >= col - 1 && z >= row - 1 && x < col - 1 + w && z < row - 1 + h)?.[0] ?? 'corridor';
}

/** Only reads facts already projected for this seat by the authoritative match. */
export class MatchPresentation {
  constructor({ reducedMotion = false } = {}) {
    this.reducedMotion = reducedMotion;
    this.events = new Map();
  }

  update(view, now) {
    const before = this.view;
    const sameMatch = before?.matchId === view.matchId;
    if (sameMatch && before && (before.fxObservedAt > view.fxObservedAt || before.epoch > view.epoch ||
        (before.epoch === view.epoch && before.me.seq > view.me.seq))) return;
    this.view = view;
    if (!playable(view) || !before || !sameMatch || !playable(before)) {
      this.events.clear();
      this.lastStep = null;
      this.tension = 0;
      return [];
    }

    const audio = [];
    const add = (type, tile = view.me.position, target = '') => {
      const key = [view.matchId, view.epoch, view.me.seq, type, target].join(':');
      const cue = base[type];
      this.events.set(key, { key, cue, started: now, tile });
      audio.push({ key: key + ':audio', asset: cue.sound, position: position(tile, cue.height) });
    };
    if (view.rulesVersion === 3) {
      if (view.me.seq > before.me.seq && view.me.feedback) {
        const feedback = view.me.feedback;
        if (feedback === 'Generator online.') add('generator');
        if (feedback === 'The container was empty.' || feedback.startsWith('Found ')) add('searched');
        if (feedback === 'Exit opened.') add('hatch');
      }
      for (const gate of view.gates ?? []) {
        const previousGate = before.gates?.find(value => value.id === gate.id);
        if (previousGate?.state !== gate.state && previousGate && ['closing', 'opening'].includes(gate.state)) {
          add('gate', gate.switches[0], gate.id);
        }
      }
      if (view.status !== before.status && view.revealedKiller) add('reveal');
      if (view.clock.cycle !== before.clock.cycle) add('turn', view.me.position, view.clock.cycle);
    }
    if (view.me.hp > before.me.hp) add('heal');
    else if (view.me.hp < before.me.hp) add('damage');
    if (view.active === view.me.id && before.active === view.me.id && view.me.seq > before.me.seq) {
      const seenBefore = new Map((before.me.containers ?? []).map(container => [container.id, container]));
      for (const { id, tile, searched } of view.me.containers ?? []) {
        // Container events are local to the searching seat. A newly visible
        // searched box is only persistent state and does not make any sound.
        if (searched && seenBefore.get(id)?.searched === false) add('searched', tile, id);
      }
    }
    if (view.me.position === before.me.position && view.me.generator?.online && before.me.generator &&
        !before.me.generator.online) add('generator');
    if (view.hatch && !before.hatch) {
      const [x, , z] = position(view.hatch.tile);
      const [sx, , sz] = position(view.me.position);
      if (Math.hypot(sx - x, sz - z) <= 4) add('hatch', view.hatch.tile);
    }
    if (view.phase === 'reveal' && before.phase !== 'reveal' && view.me.reveal?.killer) add('reveal');
    if (view.active === view.me.id && before.active !== view.me.id) add('turn');
    for (const key of this.events.keys()) {
      if (this.events.size <= 12) break;
      this.events.delete(key);
    }
    return audio;
  }

  get live() { return this.view && playable(this.view); }

  frame(point, pose, walkStart, now) {
    const anchor = [point[0], .9, point[1]];
    if (!this.live) return { anchor, items: [] };
    const room = roomAt(point, this.view.map.rooms);
    const items = [];
    if (!this.reducedMotion && ['control', 'kitchen', 'workshop', 'back'].includes(room)) {
      const [col, row, width, height] = this.view.map.rooms[room];
      const time = now / 1000;
      const phase = time * .32 + col * .88;
      items.push({ id: room === 'kitchen' ? 'p02.steam' : 'p02.dust_mote', key: 'room-air:' + room,
        time, position: [col - 1 + width * .66, .36, row - 1 + height * .62],
        settings: { scale: room === 'kitchen' ? .64 : .15, opacity: .09 + .07 * Math.sin(phase),
          x: .16 * Math.sin(phase * 2), y: .13 * Math.cos(phase) }, loop: true });
    }
    if (pose?.step != null && !pose.passage) {
      const step = walkStart + ':' + pose.step;
      if (step !== this.lastStep) {
        this.lastStep = step;
        const surface = this.view.me.floor === 'B1' || ['workshop', 'control', 'back'].includes(room) ? 'metal' :
          ['high', 'office'].includes(room) ? 'wood' : 'marble';
        const variant = 1 + pose.step % 2;
        const cue = { sound: `p12.step_${surface}_0${variant}`, length: .32, height: .08, foot: true };
        this.events.set('step:' + step, { key: 'step:' + step, cue, started: now, tile: this.view.me.position });
      }
    }
    for (const [key, event] of this.events) {
      const { cue, tile, started } = event;
      const time = Math.max(0, (now - started) / 1000);
      if (time >= cue.length) {
        this.events.delete(key);
        continue;
      }
      const where = cue.foot ? [point[0], .08, point[1]] : position(tile, cue.height);
      if (cue.fx && !this.reducedMotion) items.push({
        id: cue.fx, key: key + ':sprite', position: where, time, loop: false, light: cue.light,
        settings: { scale: cue.light ? 1.3 : .7, opacity: cue.opacity, intensity: .85, color: cue.light ? '#b1caff' : '#ffffff' },
      });
      if (cue.sound) items.push({ id: cue.sound, key: key + ':audio', position: where,
        time, playing: true, settings: { volume: cue.foot ? .45 : .65 } });
    }
    const phase = this.view.phase;
    const restored = this.view.lights?.powered?.length ?? Object.values(this.view.power?.quadrants ?? {}).filter(Boolean).length;
    const target = phase === 'reveal' || this.view.status === 'killer' ? .82 : Math.min(.67, .15 + restored * .07 + (this.view.me.status === 'injured' ? .17 : 0));
    const delta = Math.max(0, now - (this.lastFrame ?? now));
    this.lastFrame = now;
    this.tension += (target - this.tension) * Math.min(1, delta / 1800);
    return { anchor, items, ambience: room, tension: this.tension };
  }
}
