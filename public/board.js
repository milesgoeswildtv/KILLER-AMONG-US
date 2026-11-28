import { BoardCamera, cellCenter } from './board-camera.js';
import { BoardScene } from './board-scene.js';
import { button, el, roomNames } from './ui.js';

const HIT_SIZE = 32;
const STEP_MS = 158;
const DRAG_THRESHOLD = 5;
const LANTERN_TICK = 140;

function cameraButton(text, label, action, className = 'icon-button') {
  let press;
  let lastTouch = -Infinity;
  const control = button(text, event => {
    // Keep native click for mouse and keyboard. Some touch browsers suppress
    // the click following a board drag, so a valid touch ends on pointerup.
    if (event.detail && (event.pointerType === 'touch' || event.timeStamp - lastTouch < 500)) return;
    action();
  }, className);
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
  constructor(view, move) {
    this.map = view.map;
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
    this.stage = el('div', { class: 'stage', 'aria-label': 'Navigable Headquarters board' }, canvas, this.hits, this.sprites,
      el('div', { class: 'board-alerts' }, this.lightActivation.node, this.lightExposure.node, this.infrastructure.node));
    this.scene = new BoardScene(this.map, canvas, () => {
      this.sceneDirty = true;
      this.invalidate();
    });
    this.rooms = Object.entries(this.map.rooms).map(([room, [x, y, w, h]]) => {
      const label = el('span', { class: 'room-name' }, el('span', {}, roomNames[room]));
      this.sprites.append(label);
      return { label, x: x - 1 + w / 2, y: y - 1 + h / 2, reach: Math.min(w, h) * 0.30 };
    });

    this.hatch = el('span', { class: 'hatch-marker', hidden: true }, 'Escape hatch');
    this.sprites.append(this.hatch);
    this.status = el('span', { class: 'board-summary' });
    this.floodStatus = el('div', { class: 'flood-status' });
    this.zoom = el('span', { class: 'zoom-value' });
    const rotate = direction => {
      this.camera.turn(direction, performance.now(), this.motion.matches);
      this.invalidate();
    };
    this.root = el('section', { class: 'board-panel', 'aria-label': 'Full Tilt Headquarters' },
      el('header', { class: 'board-header' }, el('div', {},
        el('span', { class: 'kicker' }, 'THE BOARD'), el('h2', {}, 'Full Tilt HQ')), this.status),
      this.floodStatus,
      this.stage,
      el('footer', { class: 'board-footer' },
        el('div', { class: 'legend' }, el('span', { class: 'legend-dot legal' }), 'Legal destination',
          el('span', { class: 'legend-dot self' }), 'You'),
        el('div', { class: 'board-tools', role: 'group', 'aria-label': 'Board camera' },
          el('div', { class: 'camera-turn' },
            cameraButton('↶', 'Rotate left', () => rotate(-1)),
            cameraButton('↷', 'Rotate right', () => rotate(1))),
          el('div', { class: 'zoom-tools' },
            cameraButton('−', 'Zoom out', () => this.zoomBy(0.8)),
            this.zoom, cameraButton('+', 'Zoom in', () => this.zoomBy(1.25))),
          el('div', { class: 'camera-turn' },
            cameraButton('You', 'Center on your piece', () => {
              this.camera.center(this.view.me.position);
              this.invalidate();
            }, 'icon-button wide'),
            cameraButton('Fit', 'Fit', () => {
              this.camera.fit();
              this.invalidate();
            }, 'icon-button wide')))));

    this.bindCamera();
    this.resize = new ResizeObserver(entries => {
      const { width, height } = entries[0].contentRect;
      if (!width || !height) return;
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
    this.status.textContent = view.routing ? 'Doors ' + view.routing + ' · Passages ' + (view.passageOpen ? 'open' : 'locked') : '';
    this.hatch.hidden = !view.hatch;
    this.status.title = this.status.textContent;
    const { lights } = view;
    const wing = lights?.wing === 'WEST' ? 'West Wing' : 'East Wing';
    const turns = lights?.turnsRemaining;
    this.floodStatus.textContent = lights
      ? `Flood Lights · ${wing} · ${turns} ${turns === 1 ? 'turn' : 'turns'} left`
      : '';
    this.lightActivation.update(lights?.activation, `FLOOD LIGHTS ACTIVATED · ${wing}`);
    this.lightExposure.update(lights?.exposure, 'PLAYER EXPOSED');
    if (previous) {
      const event = view.phase === 'discussion' && previous.phase === 'turn' ? 'CASE CONFERENCE'
        : view.routing !== previous.routing ? `DOORS REROUTED · ${view.routing}`
          : view.passageOpen !== previous.passageOpen ? `SECRET PASSAGES ${view.passageOpen ? 'OPEN' : 'LOCKED'}` : null;
      if (event) this.infrastructure.update({ id: view.epoch + event, remainingMs: 2800 }, event);
    }
    const keys = Object.keys(view.me.routes);
    const signature = JSON.stringify(view.me.routes);
    if (signature !== this.routeSignature) {
      this.routeSignature = signature;
      this.route = [];
      this.hotTile = null;
      this.hits.replaceChildren(...keys.map(key => {
        const [x, y] = cellCenter(key);
        const target = el('span', { class: 'tile target', 'data-tile': key,
          title: (this.roomAt(key) ?? 'Corridor') + ' · ' + view.me.routes[key].length + ' spaces' });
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
      if (!marker) {
        const node = el('div', { class: 'piece' + (mine ? ' mine' : ''), 'data-player': player.id },
          el('span', { class: 'piece-shadow' }),
          player.piece ? el('img', { src: player.piece, alt: '', draggable: 'false' })
            : el('span', { class: 'piece-letter' }, player.character.slice(0, 1)),
          el('span', { class: 'piece-label' }, mine ? 'You' : player.character));
        marker = { node, mine };
        this.markers.set(player.id, marker);
        this.sprites.append(node);
      }
      marker.node.classList.toggle('exposed', litTiles.has(player.position));
      const index = stacks.get(player.position) ?? 0;
      stacks.set(player.position, index + 1);
      const [x, y] = cellCenter(player.position);
      marker.point = [x + index * 0.23, y - index * 0.15];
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
        this.paint(this.camera.transform, pose, now);
        if (rotating || this.walk) this.invalidate();
      });
    }
  }

  paint(camera, pose, now) {
    const changed = camera.matrix.some((value, i) => value !== this.renderedCamera?.matrix[i]);
    this.renderedCamera = camera;
    if (changed) {
      const [a, b, c, d, e, f] = camera.matrix;
      this.hits.style.transform = `matrix(${a / HIT_SIZE},${b / HIT_SIZE},${c / HIT_SIZE},${d / HIT_SIZE},${e},${f})`;
      for (const { label, x, y, reach } of this.rooms) {
        at(label, ...camera.point(x + camera.sin * reach, y + camera.cos * reach, 0.08));
      }
      const size = Math.max(15, Math.min(47, camera.scale * 0.91));
      this.sprites.style.setProperty('--piece-size', size + 'px');
      this.sprites.toggleAttribute('data-compact', camera.scale < 14);
    }
    const zoom = Math.round(this.camera.zoom * 100) + '%';
    if (this.zoom.textContent !== zoom) this.zoom.textContent = zoom;
    const walking = this.stage.classList.contains('walking');
    const lightTime = this.motion.matches ? 0 : Math.floor(now / LANTERN_TICK) * LANTERN_TICK;
    if (pose?.heading) {
      this.lanternHeading = this.lanternHeading.map((value, axis) => value + (pose.heading[axis] - value) * 0.23);
    }
    if (changed || pose || this.sceneDirty || this.drawnView !== this.view || this.drawnLightTime !== lightTime ||
        this.drawnRoute !== this.route || this.drawnWalking !== walking) {
      this.scene.draw(camera, this.view, this.route, walking, pose?.point ?? cellCenter(this.view.me.position),
        this.lanternHeading, lightTime);
      this.sceneDirty = false;
      this.drawnView = this.view;
      this.drawnLightTime = lightTime;
      this.drawnRoute = this.route;
      this.drawnWalking = walking;
    }
    if (this.view.hatch) at(this.hatch, ...camera.point(...cellCenter(this.view.hatch.tile), 0.08));
    for (const marker of this.markers.values()) {
      const moving = marker.mine && pose;
      const [x, y] = moving ? pose.point : marker.point;
      marker.node.style.opacity = moving ? pose.opacity : '1';
      at(marker.node, ...camera.point(x, y, 0.08 + (moving ? pose.lift : 0)));
    }
  }

  showRoute(key) {
    if (key === this.hotTile) return;
    this.hotTile = key;
    this.route = this.view.me.routes[key] ?? [];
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
    const frame = Math.max(0, (now - started) / STEP_MS);
    const index = Math.floor(frame);
    if (index >= steps.length - 1) {
      this.finishWalk();
      return null;
    }
    const progress = frame - index;
    const from = steps[index];
    const to = steps[index + 1];
    if (Math.abs(to[0] - from[0]) + Math.abs(to[1] - from[1]) > 1) {
      return { point: progress < 0.5 ? from : to, opacity: 0.4 + Math.abs(1 - progress * 2) * 0.6, lift: 0 };
    }
    return {
      point: from.map((value, axis) => value + (to[axis] - value) * progress),
      heading: [to[0] - from[0], to[1] - from[1]],
      opacity: 1, lift: Math.sin(progress * Math.PI) * 0.025,
    };
  }

  zoomBy(factor, anchor = [this.camera.width / 2, this.camera.height / 2]) {
    this.camera.moveAnchor(anchor, anchor, factor);
    this.showRoute(null);
    this.invalidate();
  }

  localPoint(event) {
    const rect = this.stage.getBoundingClientRect();
    return [event.clientX - rect.left - this.stage.clientLeft, event.clientY - rect.top - this.stage.clientTop];
  }

  tileAt(point) {
    if (!this.renderedCamera || this.stage.classList.contains('walking') ||
        point[0] < 0 || point[1] < 0 || point[0] >= this.camera.width || point[1] >= this.camera.height) return null;
    const [x, y] = this.renderedCamera.ground(...point);
    const key = `${Math.floor(x) + 1},${Math.floor(y) + 1}`;
    return Object.hasOwn(this.view.me.routes, key) ? key : null;
  }

  bindCamera() {
    const midpoint = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    this.stage.addEventListener('pointerdown', event => {
      if (event.button !== 0 || this.pointers.size === 2) return;
      if (!this.pointers.size) this.dragged = false;
      this.pointers.set(event.pointerId, this.localPoint(event));
      if (this.pointers.size === 2) this.dragged = true;
      this.stage.setPointerCapture(event.pointerId);
    });
    this.stage.addEventListener('pointermove', event => {
      const point = this.localPoint(event);
      const before = this.pointers.get(event.pointerId);
      if (!before) {
        if (!this.pointers.size && event.pointerType === 'mouse') this.showRoute(this.tileAt(point));
        return;
      }
      if (!this.dragged && distance(before, point) < DRAG_THRESHOLD) return;
      this.dragged = true;
      this.pointers.set(event.pointerId, point);
      if (this.pointers.size === 2) {
        const other = [...this.pointers].find(([id]) => id !== event.pointerId)[1];
        this.camera.moveAnchor(midpoint(before, other), midpoint(point, other),
          distance(point, other) / Math.max(1, distance(before, other)));
      } else {
        this.camera.moveAnchor(before, point);
      }
      this.showRoute(null);
      this.invalidate();
    });
    this.stage.addEventListener('pointerup', event => {
      if (!this.pointers.delete(event.pointerId) || this.dragged) return;
      const key = this.tileAt(this.localPoint(event));
      if (key) this.move(key);
    });
    this.stage.addEventListener('pointercancel', event => this.pointers.delete(event.pointerId));
    this.stage.addEventListener('lostpointercapture', event => this.pointers.delete(event.pointerId));
    this.stage.addEventListener('pointerleave', () => this.showRoute(null));
    this.stage.addEventListener('wheel', event => {
      event.preventDefault();
      const multiplier = event.deltaMode === 1 ? 16 : 1;
      const strength = Math.min(160, Math.max(-160, event.deltaY * multiplier));
      this.zoomBy(Math.exp(-strength * 0.0025), this.localPoint(event));
    }, { passive: false });
  }
}
