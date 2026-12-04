import { BoardCamera, cellCenter } from './board-camera.js';
import { BoardScene } from './board-scene.js';
import { button, el, roomNames } from './ui.js';
import { MatchPresentation } from './fx/match-presentation.js';

const HIT_SIZE = 32;
const STEP_MS = 158;
const DRAG_THRESHOLD = 5;
const LANTERN_TICK = 140;
const DISTRESS_BEARINGS = new Map([
  ['east', [1, 0]], ['southeast', [1, 1]], ['south', [0, 1]], ['southwest', [-1, 1]],
  ['west', [-1, 0]], ['northwest', [-1, -1]], ['north', [0, -1]], ['northeast', [1, -1]],
]);

function rotateButton(text, label, action) {
  let press;
  let lastTouch = -Infinity;
  const control = button(text, event => {
    // Keep native click for mouse and keyboard. Some touch browsers suppress
    // the click following a board drag, so a valid touch ends on pointerup.
    if (event.detail && (event.pointerType === 'touch' || event.timeStamp - lastTouch < 500)) return;
    action();
  }, 'icon-button');
  control.setAttribute('aria-label', label);
  control.title = label;
  control.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch') press = { id: event.pointerId, x: event.clientX, y: event.clientY };
    else lastTouch = -Infinity;
  });
  control.addEventListener('pointercancel', () => { press = null; });
  control.addEventListener('pointerup', event => {
    if (event.pointerId !== press?.id) return;
    const distance = Math.hypot(event.clientX - press.x, event.clientY - press.y);
    press = null;
    if (distance > DRAG_THRESHOLD * 2) return;
    const bounds = control.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) return;
    lastTouch = event.timeStamp;
    action();
  });
  return control;
}

function at(element, x, y) {
  element.style.transform = `translate3d(${x}px,${y}px,0)`;
}

function signal(className) {
  const text = el('span', { class: className });
  const node = el('div', { role: 'status', 'aria-atomic': 'true' }, text);
  let id;
  let timer;
  return {
    node,
    update(notice, message) {
      if (id === notice?.id) return;
      id = notice?.id;
      clearTimeout(timer);
      text.textContent = notice ? message : '';
      if (notice) timer = setTimeout(() => { text.textContent = ''; }, notice.remainingMs);
    },
  };
}

export class Board {
  constructor(view, move, { presentationPreview = false } = {}) {
    this.map = view.map;
    this.concurrent = view.rulesVersion === 3;
    this.move = move;
    this.camera = new BoardCamera(this.map);
    this.motion = matchMedia('(prefers-reduced-motion: reduce)');
    this.markers = new Map();
    this.pointers = new Map();
    this.route = [];
    this.lanternHeading = [0.8, 0.6];

    const canvas = el('canvas', { class: 'tabletop-surface', 'aria-hidden': 'true' });
    this.hits = el('div', { class: 'hit-plane', 'aria-hidden': 'true' });
    this.sprites = el('div', { class: 'tabletop-layer', 'aria-hidden': 'true' });
    this.lightActivation = signal('flood-announcement');
    this.lightExposure = signal('flood-exposure');
    this.infrastructure = signal('board-event');
    this.curtain = el('div', { class: 'passage-curtain', 'aria-hidden': 'true' });
    this.distressArrow = el('span', { class: 'distress-arrow', 'aria-hidden': 'true' }, '↑');
    this.distress = el('div', { class: 'board-distress', role: 'status', hidden: true },
      this.distressArrow, el('span'));
    this.stage = el('div', { class: 'stage' + (this.concurrent ? ' concurrent-board' : ''), 'aria-label': 'Navigable Headquarters board' }, canvas, this.hits, this.sprites,
      this.curtain, this.distress,
      el('div', { class: 'board-alerts' }, this.lightActivation.node, this.lightExposure.node, this.infrastructure.node));
    this.scene = new BoardScene(this.map, canvas, () => {
      this.sceneDirty = true;
      this.invalidate();
    });
    if (presentationPreview) {
      this.matchFX = new MatchPresentation({ reducedMotion: this.motion.matches });
      this.presentationAudio = button('Enable FX audio', async () => {
        const audio = this.fx?.audio;
        if (!audio) return;
        try {
          if (audio.ready) await audio.suspend();
          else await audio.resume();
          this.presentationAudio.textContent = audio.ready ? 'Mute FX audio' : 'Enable FX audio';
          this.sceneDirty = true;
          this.invalidate();
        } catch {
          this.presentationAudio.textContent = 'FX audio unavailable';
        }
      }, 'button', true);
      const tier = matchMedia('(max-width: 720px)').matches ? 'low' : 'standard';
      this.scene.enablePresentation({ tier, allowPrototype: true, invalidate: () => {
        this.sceneDirty = true;
        this.invalidate();
      } })?.then(fx => {
        if (this.disconnected || !fx) return;
        this.fx = fx;
        for (const cue of ['p06.healing', 'p06.damage', 'p06.activation', 'p03.power_surge']) this.fx.preload(cue);
        canvas.dataset.presentation = 'preview';
        this.presentationAudio.disabled = false;
        this.sceneDirty = true;
        this.invalidate();
      }).catch(() => { this.presentationAudio.textContent = 'FX preview unavailable'; });
    }
    this.rooms = Object.entries(this.map.rooms).map(([room, [x, y, w, h]]) => {
      const label = el('span', { class: 'room-name' }, el('span', {}, roomNames[room]));
      this.sprites.append(label);
      return { label, x: x - 1 + w / 2, y: y - 1 + h / 2, reach: Math.min(w, h) * 0.42 };
    });

    this.trapLayer = el('div');
    this.containerLayer = el('div');
    this.sprites.append(this.trapLayer, this.containerLayer);
    this.hatch = el('span', { class: 'hatch-marker', hidden: true }, 'Escape hatch');
    this.sprites.append(this.hatch);
    this.status = el('span', { class: 'board-summary' });
    this.floodStatus = el('div', { class: 'flood-status' });
    const rotate = direction => {
      this.camera.turn(direction, performance.now(), this.motion.matches);
      this.invalidate();
    };
    this.root = el('section', { class: 'board-panel', 'aria-label': 'Full Tilt Headquarters' },
      el('header', { class: 'board-header' }, el('div', {},
        el('span', { class: 'kicker' }, 'THE BOARD'), el('h2', {}, 'Full Tilt HQ')), this.status),
      this.stage,
      el('footer', { class: 'board-footer' },
        el('div', { class: 'legend' }, el('span', { class: 'legend-dot legal' }), 'Legal destination',
          el('span', { class: 'legend-dot self' }), 'You'),
        el('div', { class: 'board-tools', role: 'group', 'aria-label': 'Board rotation' },
          rotateButton('↶', 'Rotate left', () => rotate(-1)),
          rotateButton('⌖', 'Recenter on player', () => {
            this.camera.follow(this.walkPose(performance.now())?.point ?? cellCenter(this.view.me.position), performance.now(), true);
            this.invalidate();
          }),
          rotateButton('↷', 'Rotate right', () => rotate(1)))),
      this.floodStatus);

    this.bindPicking();
    this.resize = new ResizeObserver(entries => {
      const { width, height } = entries[0].contentRect;
      if (!width || !height) return;
      for (const room of this.rooms) {
        room.halfWidth = room.label.offsetWidth / 2;
        room.halfHeight = room.label.offsetHeight / 2;
      }
      this.camera.resize(width, height);
      this.scene.resize(width, height);
      this.sceneDirty = true;
      this.invalidate();
    });
    this.resize.observe(this.stage);
    this.viewport = new IntersectionObserver(([entry]) => { this.onScreen = entry.isIntersecting; });
    this.viewport.observe(this.stage);
    this.flicker = setInterval(() => {
      if (this.onScreen && !document.hidden && !this.motion.matches) this.invalidate();
    }, LANTERN_TICK);
    this.update(view);
  }

  disconnect() {
    this.disconnected = true;
    this.scene.disconnect();
    this.resize.disconnect();
    this.viewport.disconnect();
    clearInterval(this.flicker);
    cancelAnimationFrame(this.frame);
    this.finishWalk();
    this.lightActivation.update(null);
    this.lightExposure.update(null);
    this.infrastructure.update(null);
  }

  update(view) {
    const previous = this.view;
    this.view = view;
    this.clockOffset = view.clock ? view.clock.now - performance.now() : 0;
    const cues = this.matchFX?.update(view, performance.now()) ?? [];
    for (const { key, asset, position } of cues) this.fx?.playCue(key, asset, position);
    if (this.concurrent && previous) {
      const previousSerial = previous.me.trace.at(-1)?.serial ?? 0;
      const path = view.me.trace.filter(step => step.serial > previousSerial);
      if (path.length && path[0].serial === previousSerial + 1 && !this.motion.matches) {
        if (this.walk && this.walk.steps.length < 24) this.walk.steps.push(...path.map(step => cellCenter(step.tile)));
        else if (this.walk) this.finishWalk();
        else this.animate({ from: previous.me.position, path: path.map(step => step.tile) });
      } else if (previous.me.position !== view.me.position) this.finishWalk();
    }
    this.hatch.hidden = !view.hatch;
    this.status.textContent = view.routing ? 'Doors ' + view.routing + ' · Passages ' + (view.passageOpen ? 'open' : 'locked') : '';
    const traps = view.active || this.concurrent ? view.me.traps ?? [] : [];
    const trapSignature = traps.join(';');
    if (trapSignature !== this.trapSignature) {
      this.trapSignature = trapSignature;
      this.trapMarkers = traps.map(tile => ({
        point: cellCenter(tile), node: el('span', { class: 'trap-marker', title: 'Your armed trap' }),
      }));
      this.trapLayer.replaceChildren(...this.trapMarkers.map(marker => marker.node));
    }
    const containers = this.concurrent ? view.markers ?? [] : view.me.containers ?? [];
    const containerSignature = JSON.stringify(containers);
    if (this.containerSignature !== containerSignature) {
      this.containerSignature = containerSignature;
      this.containerMarkers = containers.map(({ tile, label, searched }) => ({
        point: cellCenter(tile),
        node: el('span', { class: 'container-marker' + (searched ? ' searched' : ''),
          title: searched ? label + ' · Searched' : label },
        searched ? '✓' : this.concurrent && (label.startsWith('Escape ') || label.endsWith('generator')) ? label : '◇'),
      }));
      this.containerLayer.replaceChildren(...this.containerMarkers.map(marker => marker.node));
    }
    const call = view.me.distress?.at(-1);
    this.distressDirection = DISTRESS_BEARINGS.get(call?.direction);
    this.distress.hidden = !call;
    this.distressArrow.hidden = !this.distressDirection;
    const distressText = call ? 'Distress · ' + call.direction : '';
    if (this.distress.lastChild.textContent !== distressText) this.distress.lastChild.textContent = distressText;
    this.status.title = this.status.textContent;
    const { lights } = view;
    const wing = lights?.wing === 'WEST' ? 'West Wing' : 'East Wing';
    const turns = lights?.turnsRemaining;
    this.floodStatus.textContent = !this.concurrent && lights
      ? `Flood Lights · ${wing} · ${turns} ${turns === 1 ? 'turn' : 'turns'} left`
      : '';
    this.lightActivation.update(lights?.activation, `FLOOD LIGHTS ACTIVATED · ${wing}`);
    this.lightExposure.update(lights?.exposure, 'PLAYER EXPOSED');
    if (previous) {
      const revealed = view.phase === 'reveal' && previous.phase !== 'reveal'
        ? view.players.find(player => player.id === view.me.reveal?.killer) : null;
      const event = this.concurrent && view.status !== previous.status && view.revealedKiller ?
        'LØCKDØWN · ' + view.players.find(player => player.id === view.revealedKiller).character :
        this.concurrent && view.shutdown && !previous.shutdown ? 'AUXILIARY CIRCUITS SHUT DOWN' : revealed ? `KILLER REVEALED · ${revealed.character}`
        : view.phase === 'discussion' && previous.phase === 'turn' ? 'CASE CONFERENCE'
        : view.routing !== previous.routing ? `DOORS REROUTED · ${view.routing}`
          : view.passageOpen !== previous.passageOpen ? `SECRET PASSAGES ${view.passageOpen ? 'OPEN' : 'LOCKED'}` : null;
      if (event) this.infrastructure.update({ id: view.epoch + event, remainingMs: 2800 }, event);
    }
    const routes = view.me.routes ?? view.me.destinations;
    const keys = Object.keys(routes);
    const signature = JSON.stringify(routes);
    if (signature !== this.routeSignature) {
      this.routeSignature = signature;
      this.route = [];
      this.hotTile = null;
      this.hits.replaceChildren(...keys.map(key => {
        const [x, y] = cellCenter(key);
        const target = el('span', { class: 'tile target', 'data-tile': key,
          title: (this.roomAt(key) ?? 'Corridor') + ' · ' + (this.concurrent ? routes[key] + ' MP' : routes[key].length + ' spaces') });
        target.style.left = (x - 0.5) * HIT_SIZE + 'px';
        target.style.top = (y - 0.5) * HIT_SIZE + 'px';
        return target;
      }));
    }

    const self = view.players.find(player => player.id === view.me.id && player.position);
    const visible = view.players.filter(player => player.id !== view.me.id && player.position);
    if (self) visible.unshift(self);
    const litTiles = new Set(lights?.tiles);
    for (const [id, marker] of this.markers) {
      if (!visible.some(player => player.id === id)) {
        marker.node.remove();
        this.markers.delete(id);
      }
    }
    const stacks = new Map();
    for (const player of visible) {
      const mine = player.id === view.me.id;
      let marker = this.markers.get(player.id);
      if (!marker || marker.character !== player.character || marker.piece !== player.piece) {
        marker?.node.remove();
        const letter = el('span', { class: 'piece-letter' }, player.character.slice(0, 1));
        const artwork = player.piece ? el('img', { class: 'piece-token', alt: '', draggable: 'false' }) : null;
        if (artwork) {
          artwork.addEventListener('load', () => {
            this.sceneDirty = true;
            this.invalidate();
          }, { once: true });
          artwork.addEventListener('error', () => artwork.replaceWith(letter), { once: true });
          artwork.src = player.piece;
        }
        const node = el('div', { class: 'piece' + (mine ? ' mine' : ''), 'data-player': player.id },
          el('span', { class: 'piece-shadow' }), artwork ?? letter,
          el('span', { class: 'piece-label' }, mine ? 'You' : player.character));
        marker = { node, mine, character: player.character, piece: player.piece, artwork, heading: [0, 1] };
        this.markers.set(player.id, marker);
        this.sprites.append(node);
      }
      marker.node.classList.toggle('interacting', Boolean(player.interacting));
      marker.node.classList.toggle('exposed', litTiles.has(player.position));
      const index = stacks.get(player.position) ?? 0;
      stacks.set(player.position, index + 1);
      const [x, y] = cellCenter(player.position);
      const next = [x + index * 0.23, y - index * 0.15];
      if (marker.point && next.some((value, axis) => value !== marker.point[axis])) {
        marker.heading = next.map((value, axis) => value - marker.point[axis]);
      }
      marker.point = next;
    }
    this.invalidate();
  }

  roomAt(key) {
    const [tx, ty] = cellCenter(key);
    for (const [id, [x, y, w, h]] of Object.entries(this.map.rooms)) {
      if (tx >= x - 1 && tx < x - 1 + w && ty >= y - 1 && ty < y - 1 + h) return roomNames[id];
    }
    return null;
  }

  invalidate() {
    if (!this.disconnected && !this.frame) {
      this.frame = requestAnimationFrame(now => {
        this.frame = null;
        if (!this.scene.width) return;
        const rotating = this.camera.step(now);
        const pose = this.walkPose(now);
        const tile = this.view.me.position;
        const point = pose?.point ?? cellCenter(tile);
        const snap = this.motion.matches || pose?.passage || (!pose && tile !== this.trackedTile);
        const following = this.camera.follow(point, now, snap);
        this.trackedTile = tile;
        this.paint(this.camera.transform, pose, point, now);
        if (rotating || following || this.walk || (this.fx && !this.fx.disposed && this.matchFX.events.size)) this.invalidate();
      });
    }
  }

  paint(camera, pose, point, now) {
    const changed = camera.matrix.some((value, i) => value !== this.renderedCamera?.matrix[i]);
    this.renderedCamera = camera;
    if (changed) {
      const [a, b, c, d, e, f] = camera.matrix;
      this.hits.style.transform = `matrix(${a / HIT_SIZE},${b / HIT_SIZE},${c / HIT_SIZE},${d / HIT_SIZE},${e},${f})`;
      for (const { label, x, y, reach, halfWidth, halfHeight } of this.rooms) {
        const [left, top] = camera.point(x + camera.sin * reach, y + camera.cos * reach, 0.08);
        const inFrame = left >= halfWidth && left <= this.camera.width - halfWidth &&
          top >= halfHeight && top <= this.camera.height - halfHeight;
        label.style.visibility = inFrame ? 'visible' : 'hidden';
        if (inFrame) at(label, left, top);
      }
      const size = Math.max(15, Math.min(47, camera.scale * 0.91));
      this.sprites.style.setProperty('--piece-size', size + 'px');
    }
    if (this.distressDirection) {
      const [x, z] = this.distressDirection;
      const [a, b, c, d] = camera.matrix;
      this.distressArrow.style.rotate = Math.atan2(a * x + c * z, -b * x - d * z) + 'rad';
    }
    this.curtain.style.opacity = pose?.curtain ?? 0;
    const walking = !this.concurrent && this.stage.classList.contains('walking');
    const lightTime = this.motion.matches ? 0 : Math.floor(now / LANTERN_TICK) * LANTERN_TICK;
    const effectsReady = this.fx && !this.fx.disposed;
    const effectFrame = effectsReady && (pose || this.matchFX.events.size) && now - (this.lastFXFrame ?? 0) >= 1000 / this.fx.limits.frameRate;
    if (pose?.heading) {
      this.lanternHeading = this.lanternHeading.map((value, axis) => value + (pose.heading[axis] - value) * 0.23);
    }
    const serverTime = now + this.clockOffset;
    const gateMotion = !this.motion.matches && this.view.gates?.some(gate =>
      ['opening', 'closing'].includes(gate.state) && serverTime <= gate.until);
    if (changed || pose || gateMotion || effectFrame || this.sceneDirty || this.drawnView !== this.view || this.drawnLightTime !== lightTime ||
        this.drawnRoute !== this.route || this.drawnWalking !== walking) {
      const units = [...this.markers].map(([id, marker]) => {
        const moving = marker.mine && pose;
        const [x, z] = moving ? pose.point : marker.point;
        return { id, character: marker.character, mine: marker.mine, x, z, lift: moving ? (pose.lift ?? 0) : 0,
          artwork: marker.artwork?.complete && marker.artwork.naturalWidth ? marker.artwork : null,
          heading: marker.mine && pose?.heading ? this.lanternHeading : marker.heading,
          downed: marker.mine ? this.view.me.status === 'downed' : Boolean(this.view.players.find(player => player.id === id)?.downed) };
      });
      const presentation = effectsReady && this.matchFX.frame(point, pose, this.walk?.started, now);
      if (presentation) this.lastFXFrame = now;
      this.worldUnits = this.scene.draw(camera, this.view, this.route, walking, point, this.lanternHeading, lightTime,
        { subject: point, units, presentation, gateMotion, serverTime,
          markers: this.view.markers?.filter(marker => ['Underbelly access', 'Access ladder', 'Emergency egress'].includes(marker.label)) });
      this.sceneDirty = false;
      this.drawnView = this.view;
      this.drawnLightTime = lightTime;
      this.drawnRoute = this.route;
      this.drawnWalking = walking;
    }
    if (gateMotion) this.invalidate();
    if (this.view.hatch) at(this.hatch, ...camera.point(...cellCenter(this.view.hatch.tile), 0.08));
    for (const markers of [this.trapMarkers, this.containerMarkers]) {
      for (const marker of markers) at(marker.node, ...camera.point(...marker.point, 0.08));
    }
    for (const marker of this.markers.values()) {
      const moving = marker.mine && pose;
      const [x, y] = moving ? pose.point : marker.point;
      marker.node.classList.toggle('world-unit', Boolean(this.worldUnits));
      const downed = marker.mine && this.view.me.status === 'downed';
      const labelHeight = this.worldUnits ? (downed ? (marker.artwork?.naturalWidth ? .55 : .33) : 1.02) : .08;
      at(marker.node, ...camera.point(x, y, labelHeight + (moving ? pose.lift : 0)));
    }
  }

  showRoute(key) {
    if (key === this.hotTile) return;
    this.hotTile = key;
    this.route = this.concurrent ? (key ? [key] : []) : this.view.me.routes[key] ?? [];
    this.invalidate();
  }

  animate(travel) {
    if (!travel?.path.length || this.motion.matches || this.disconnected) return;
    this.showRoute(null);
    return new Promise(resolve => {
      this.walk = {
        resolve, started: performance.now(),
        steps: [travel.from, ...travel.path].map(cellCenter),
      };
      this.stage.classList.add('walking');
      this.invalidate();
    });
  }

  finishWalk() {
    if (!this.walk) return;
    const { resolve, steps } = this.walk;
    const own = [...this.markers.values()].find(marker => marker.mine);
    if (own) own.point = steps.at(-1);
    this.walk = null;
    this.stage.classList.remove('walking');
    resolve();
  }

  walkPose(now) {
    if (!this.walk) return null;
    const { steps, started } = this.walk;
    let elapsed = Math.max(0, now - started);
    for (let index = 1; index < steps.length; index++) {
      const from = steps[index - 1];
      const to = steps[index];
      const heading = [to[0] - from[0], to[1] - from[1]];
      const passage = Math.abs(heading[0]) + Math.abs(heading[1]) > 1;
      const duration = passage ? STEP_MS * 3 : STEP_MS;
      if (elapsed < duration) {
        const progress = elapsed / duration;
        if (passage) {
          // Cut to the arrival behind an opaque frame. Never pan across HQ.
          const curtain = Math.min(1, 3 * progress, 3 * (1 - progress));
          return { point: progress < 0.5 ? from : to, passage, curtain, lift: 0 };
        }
        return {
          point: from.map((value, axis) => value + heading[axis] * progress),
          heading, step: index, lift: Math.sin(progress * Math.PI) * 0.025,
        };
      }
      elapsed -= duration;
    }
    this.finishWalk();
    return null;
  }

  localPoint(event) {
    const rect = this.stage.getBoundingClientRect();
    return [event.clientX - rect.left - this.stage.clientLeft, event.clientY - rect.top - this.stage.clientTop];
  }

  tileAt(point) {
    if (!this.renderedCamera || (!this.concurrent && this.stage.classList.contains('walking')) ||
        point[0] < 0 || point[1] < 0 || point[0] >= this.camera.width || point[1] >= this.camera.height) return null;
    const [x, y] = this.renderedCamera.ground(...point);
    const key = `${Math.floor(x) + 1},${Math.floor(y) + 1}`;
    return Object.hasOwn(this.view.me.routes ?? this.view.me.destinations, key) ? key : null;
  }

  bindPicking() {
    this.stage.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      if (!this.pointers.size) this.dragged = false;
      const point = this.localPoint(event);
      const tile = event.target.closest('.tile.target');
      const target = this.concurrent && tile && this.hits.contains(tile) ? tile.dataset.tile : this.tileAt(point);
      this.pointers.set(event.pointerId, { point, target });
      if (this.pointers.size > 1) this.dragged = true;
      this.stage.setPointerCapture(event.pointerId);
    });
    this.stage.addEventListener('pointermove', event => {
      const point = this.localPoint(event);
      const start = this.pointers.get(event.pointerId);
      if (start) {
        if (Math.hypot(point[0] - start.point[0], point[1] - start.point[1]) >= DRAG_THRESHOLD) {
          this.dragged = true;
          this.showRoute(null);
        }
      } else if (!this.pointers.size && event.pointerType === 'mouse') {
        this.showRoute(this.tileAt(point));
      }
    });
    this.stage.addEventListener('pointerup', event => {
      const start = this.pointers.get(event.pointerId);
      this.pointers.delete(event.pointerId);
      if (!start || this.dragged) return;
      const point = this.localPoint(event);
      if (Math.hypot(point[0] - start.point[0], point[1] - start.point[1]) >= DRAG_THRESHOLD) return;
      const key = this.concurrent ? start.target : this.tileAt(point);
      if (key && Object.hasOwn(this.view.me.routes ?? this.view.me.destinations, key)) this.move(key);
    });
    this.stage.addEventListener('pointercancel', event => this.pointers.delete(event.pointerId));
    this.stage.addEventListener('lostpointercapture', event => this.pointers.delete(event.pointerId));
    this.stage.addEventListener('pointerleave', () => this.showRoute(null));
  }
}
