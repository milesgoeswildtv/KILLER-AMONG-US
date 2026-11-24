import { button, el, roomNames } from './ui.js';
import { gamePieceUrl } from './characters.js';

const TILE = 38;
const TILE_HEIGHT = 28;
const SIDE_NAMES = { A: 'A', B: 'B', both: 'Open' };
const props = {
  vault: ['vault', 'vault_secure_display_table.PNG'],
  control: ['control-room', 'control_main_command_console.PNG'],
  high: ['high-roller', 'high_roller_poker_table.PNG'],
  after: ['afterhours', 'art_deco_purple_gold_dj_booth.PNG'],
  casino: ['casino-floor', 'casino_roulette_table.PNG'],
  kitchen: ['kitchen', 'luxury_isometric_kitchen_island.PNG'],
  workshop: ['workshop', 'workshop_main_workbench.PNG'],
  office: ['back-office', 'back_office_executive_desk.PNG'],
  back: ['back-room', 'back_room_storage_shelving.PNG'],
};

function place(element, x, y) {
  element.style.left = (x - 1) * TILE + 'px';
  element.style.top = (y - 1) * TILE_HEIGHT + 'px';
}

function artworkBounds(width, height, reserved) {
  let best = { score: -Infinity };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let bottom = y + 1; bottom <= height; bottom++) {
        for (let right = x + 1; right <= width; right++) {
          if (reserved.some(([dx, dy]) => dx >= x && dx < right && dy >= y && dy < bottom)) continue;
          const w = right - x;
          const h = bottom - y;
          const offset = Math.hypot(x + w / 2 - width / 2, y + h / 2 - height / 2);
          const score = Math.min(w * TILE / 1.25, h * TILE_HEIGHT) - offset * 2;
          if (score > best.score) best = { x, y, w, h, score };
        }
      }
    }
  }
  return best;
}

export class Board {
  constructor(view, move) {
    this.map = view.map;
    this.move = move;
    this.cells = new Map();
    this.markers = new Map();
    this.doors = [];
    this.pointers = new Map();
    this.scale = 1;
    this.x = 0;
    this.y = 0;
    this.world = el('div', { class: 'world' });
    this.world.style.width = this.map.width * TILE + 'px';
    this.world.style.height = this.map.height * TILE_HEIGHT + 'px';
    this.stage = el('div', { class: 'stage', 'aria-label': 'Navigable Headquarters board' }, this.world);
    this.status = el('span', { class: 'board-summary' });
    this.zoom = el('span', { class: 'zoom-value' });
    this.root = el('section', { class: 'board-panel', 'aria-label': 'Full Tilt Headquarters' },
      el('header', { class: 'board-header' },
        el('div', {}, el('span', { class: 'kicker' }, 'THE BOARD'), el('h2', {}, 'Full Tilt HQ')),
        this.status),
      this.stage,
      el('footer', { class: 'board-footer' },
        el('div', { class: 'legend' }, el('span', { class: 'legend-dot legal' }), 'Legal destination',
          el('span', { class: 'legend-dot self' }), 'You'),
        el('div', { class: 'zoom-tools' }, button('−', () => this.zoomAt(0.8), 'icon-button'),
          this.zoom, button('+', () => this.zoomAt(1.25), 'icon-button'),
          button('Fit', () => this.fit(), 'icon-button wide'))));
    this.renderGeometry();
    this.bindCamera();
    this.resize = new ResizeObserver(() => {
      if (!this.fitted) this.fit();
      else this.paintCamera();
    });
    this.resize.observe(this.stage);
    this.update(view);
  }

  disconnect() { this.resize.disconnect(); }

  renderGeometry() {
    const footprint = new Map();
    for (const [room, [x, y, width, height]] of Object.entries(this.map.rooms)) {
      const overlay = el('div', { class: 'overlay ' + room });
      place(overlay, x, y);
      overlay.style.width = width * TILE + 'px';
      overlay.style.height = height * TILE_HEIGHT + 'px';
      const [folder, file] = props[room];
      const furnishing = el('img', {
        src: '/assets/board-ui/rooms/' + folder + '/' + file, alt: '', draggable: 'false', decoding: 'async',
      });
      const reserved = Object.values(this.map.doors[room]).flat().flatMap(([dx, dy, tx, ty]) =>
        [[dx - x, dy - y], [2 * dx - tx - x, 2 * dy - ty - y]]);
      const bounds = artworkBounds(width, height, reserved);
      furnishing.style.left = (bounds.x + 0.12) * TILE + 'px';
      furnishing.style.top = (bounds.y + 0.12) * TILE_HEIGHT + 'px';
      furnishing.style.width = (bounds.w - 0.24) * TILE + 'px';
      furnishing.style.height = (bounds.h - 0.24) * TILE_HEIGHT + 'px';
      furnishing.style.setProperty('--rotation', (this.map.rotations[room] ?? 0) + 'deg');
      overlay.append(furnishing, el('span', { class: 'room-name' }, roomNames[room]));
      this.world.append(overlay);
      for (let ty = y; ty < y + height; ty++) {
        for (let tx = x; tx < x + width; tx++) footprint.set(tx + ',' + ty, room);
      }
    }
    for (let y = 1; y <= this.map.height; y++) {
      for (let x = 1; x <= this.map.width; x++) {
        const key = x + ',' + y;
        const perimeter = x === 1 || y === 1 || x === this.map.width || y === this.map.height;
        const room = footprint.get(key);
        const tile = el('div', { class: 'tile' + (perimeter ? ' perimeter' : '') + (room ? ' interior' : ''),
          'data-tile': key });
        if ((x + y) % 2 === 0) tile.classList.add('even');
        place(tile, x, y);
        this.cells.set(key, tile);
        this.world.append(tile);
      }
    }
    for (const [x, y, tx, ty] of this.map.walls) this.drawEdge(x, y, tx, ty, 'wall');
    for (const doors of Object.values(this.map.doors)) {
      for (const [side, entries] of Object.entries(doors)) {
        for (const [x, y, tx, ty] of entries) {
          this.doors.push({ side, node: this.drawEdge(x, y, tx, ty, 'door') });
        }
      }
    }
  }

  drawEdge(x, y, tx, ty, type) {
    const vertical = x !== tx;
    const line = el('span', { class: type + (vertical ? ' vertical' : ' horizontal') });
    line.style.left = (vertical ? Math.min(x, tx) : x - 0.5) * TILE + 'px';
    line.style.top = (vertical ? y - 0.5 : Math.min(y, ty)) * TILE_HEIGHT + 'px';
    this.world.append(line);
    return line;
  }

  update(view) {
    this.view = view;
    this.status.textContent = 'Doors ' + SIDE_NAMES[view.routing] + ' · Passages ' + (view.passageOpen ? 'open' : 'locked');
    if (view.lights) this.status.textContent += ' · ' + view.lights.wing + ' lit';
    this.status.title = this.status.textContent;
    for (const { node, side } of this.doors) node.classList.toggle('open', side === 'both' || side === view.routing);
    const lights = new Set(view.lights?.tiles);
    for (const [key, tile] of this.cells) {
      const path = view.me.routes[key];
      tile.classList.remove('route');
      tile.classList.toggle('target', Boolean(path));
      tile.classList.toggle('lit', lights.has(key));
      if (path) tile.title = (this.roomAt(key) ?? 'Tile ' + key) + ' · ' + path.length + ' spaces';
      else tile.removeAttribute('title');
    }
    for (const [key, marker] of this.markers) {
      if (!view.players.some(p => p.id === key && p.position)) {
        marker.remove();
        this.markers.delete(key);
      }
    }
    const stacks = new Map();
    for (const player of view.players.filter(p => p.position)) {
      let marker = this.markers.get(player.id);
      if (!marker) {
        const isMe = player.id === view.me.id;
        const piece = view.pieces[player.character];
        marker = el('div', { class: 'piece' + (isMe ? ' mine' : ''), 'data-player': player.id },
          piece ? el('img', { src: gamePieceUrl(piece), alt: '', draggable: 'false' })
            : el('span', { class: 'piece-letter' }, player.character.slice(0, 1)),
          el('span', { class: 'piece-label' }, isMe ? 'You' : player.character));
        this.markers.set(player.id, marker);
        this.world.append(marker);
      }
      if (this.traveling && player.id === view.me.id) continue;
      const index = stacks.get(player.position) ?? 0;
      stacks.set(player.position, index + 1);
      const [x, y] = player.position.split(',').map(Number);
      place(marker, x + index * 0.28, y - index * 0.15);
    }
  }

  roomAt(key) {
    const [tx, ty] = key.split(',').map(Number);
    for (const [id, [x, y, w, h]] of Object.entries(this.map.rooms)) {
      if (tx >= x && tx < x + w && ty >= y && ty < y + h) return roomNames[id];
    }
    return null;
  }

  showRoute(key) {
    for (const tile of this.world.querySelectorAll('.route')) tile.classList.remove('route');
    for (const step of this.view.me.routes[key] ?? []) this.cells.get(step).classList.add('route');
  }

  async animate(travel) {
    const marker = this.markers.get(this.view.me.id);
    if (!marker || !travel || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.traveling = true;
    try {
      for (const step of travel.path) {
        if (!marker.isConnected) break;
        const [x, y] = step.split(',').map(Number);
        place(marker, x, y);
        await new Promise(resolve => setTimeout(resolve, 115));
      }
    } finally {
      this.traveling = false;
    }
  }

  fit() {
    if (!this.stage.clientWidth) return;
    this.fitted = true;
    this.scale = Math.min((this.stage.clientWidth - 24) / this.world.offsetWidth,
      (this.stage.clientHeight - 24) / this.world.offsetHeight);
    this.x = (this.stage.clientWidth - this.world.offsetWidth * this.scale) / 2;
    this.y = (this.stage.clientHeight - this.world.offsetHeight * this.scale) / 2;
    this.paintCamera();
  }

  paintCamera() {
    this.world.style.transform = `translate(${this.x}px,${this.y}px) scale(${this.scale})`;
    this.world.style.setProperty('--room-label-size', Math.max(15, 8.5 / this.scale) + 'px');
    this.zoom.textContent = Math.round(this.scale * 100) + '%';
  }

  zoomAt(factor, x = this.stage.clientWidth / 2, y = this.stage.clientHeight / 2) {
    const next = Math.min(2, Math.max(0.24, this.scale * factor));
    this.x = x - (x - this.x) * next / this.scale;
    this.y = y - (y - this.y) * next / this.scale;
    this.scale = next;
    this.paintCamera();
  }

  bindCamera() {
    let dragged = false;
    let pinchDistance = 0;
    const distance = () => {
      const [a, b] = this.pointers.values();
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    this.stage.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      if (!this.pointers.size) dragged = false;
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (this.pointers.size === 2) {
        pinchDistance = distance();
        dragged = true;
      }
    });
    this.stage.addEventListener('pointermove', event => {
      const pointer = this.pointers.get(event.pointerId);
      if (!pointer) {
        this.showRoute(event.target.dataset.tile);
        return;
      }
      const dx = event.clientX - pointer.x;
      const dy = event.clientY - pointer.y;
      if (!dragged && Math.hypot(dx, dy) <= 5) return;
      dragged = true;
      this.stage.setPointerCapture(event.pointerId);
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (this.pointers.size === 2) {
        const next = distance();
        const [a, b] = this.pointers.values();
        const rect = this.stage.getBoundingClientRect();
        if (pinchDistance > 0) this.zoomAt(next / pinchDistance, (a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top);
        pinchDistance = next;
      } else {
        this.x += dx;
        this.y += dy;
        this.paintCamera();
      }
    });
    this.stage.addEventListener('pointerup', event => {
      if (!dragged && this.pointers.has(event.pointerId)) {
        const key = document.elementFromPoint(event.clientX, event.clientY)?.dataset.tile;
        if (Object.hasOwn(this.view.me.routes, key)) this.move(key);
      }
      this.pointers.delete(event.pointerId);
    });
    this.stage.addEventListener('pointercancel', event => this.pointers.delete(event.pointerId));
    this.stage.addEventListener('pointerleave', event => {
      this.showRoute();
      if (!this.stage.hasPointerCapture(event.pointerId)) this.pointers.delete(event.pointerId);
    });
    this.stage.addEventListener('wheel', event => {
      event.preventDefault();
      const rect = this.stage.getBoundingClientRect();
      this.zoomAt(event.deltaY < 0 ? 1.12 : 0.89, event.clientX - rect.left, event.clientY - rect.top);
    }, { passive: false });
  }
}
