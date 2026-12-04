import { boundaryEdges, edgeOpen, visibleGateEdges } from './board-architecture.js';
import { BoardLighting } from './board-lighting.js';
import { HeadquartersArt } from './headquarters-art.js';
import { RoomArt } from './room-art.js';

// Room surfaces and model furniture are visual layers over the server's tile graph.
const rooms = {
  vault: { floor: 'stone', tone: '#373b3e', light: '#ffc65e', props: ['vault-display', 'vault-safes'] },
  control: { floor: 'marble', tone: '#202c32', light: '#63d4e7', props: ['control-console', 'control-servers'] },
  high: { floor: 'parquet', tone: '#45332a', light: '#eac071', props: ['roller-table', 'roller-bar'] },
  after: { floor: 'plum', tone: '#382437', light: '#d889df', props: ['afterhours-dj', 'afterhours-lounge'] },
  casino: { floor: 'casino', tone: '#48252e', light: '#ffc475', props: ['casino-roulette', 'casino-poker', 'casino-slots'] },
  kitchen: { floor: 'stone', tone: '#45413a', light: '#ffdcaa', props: ['kitchen-island', 'kitchen-line'] },
  workshop: { floor: 'marble', tone: '#33352e', light: '#e9b86b', props: ['workshop-bench', 'workshop-cart'] },
  office: { floor: 'velvet', tone: '#413128', light: '#ffd49d', props: ['office-desk', 'office-records'] },
  back: { floor: 'marble', tone: '#2b3030', light: '#c4bc89', props: ['back-shelves', 'back-crates'] },
};

const faces = [
  [0, 1, 0, -1, '#2b2926'], [1, 2, 1, 0, '#302b25'],
  [2, 3, 0, 1, '#181a19'], [3, 0, -1, 0, '#211f1d'],
];
const xy = key => key.split(',').map(Number);
const cellEdge = ([x, y, tx, ty]) => [x, y, tx, ty].join(',');
const WALL_WIDTH = 0.14;
const shaded = new Map();

function shade(color, light) {
  const level = Math.round(light * 16);
  if (level === 16) return color;
  const key = color + level;
  if (!shaded.has(key)) {
    const weight = level / 16;
    const mix = (index, base) => Math.round(base * (1 - weight) + Number.parseInt(color.slice(index, index + 2), 16) * weight);
    shaded.set(key, `rgb(${mix(1, 7)} ${mix(3, 12)} ${mix(5, 15)})`);
  }
  return shaded.get(key);
}

function rectangularPath(ctx, points) {
  ctx.beginPath();
  for (const [x, y] of points) ctx.lineTo(x, y);
  ctx.closePath();
}

function box(ctx, camera, rect, z0, z1, cap, trim, light = 1) {
  const { x, y, w, h } = rect;
  const footprint = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  const top = footprint.map(([x, y]) => camera.point(x, y, z1));
  for (const [i, j, nx, ny, tone] of faces) {
    if (camera.sin * nx + camera.cos * ny <= 0) continue;
    const from = camera.point(...footprint[i], z0);
    const to = camera.point(...footprint[j], z0);
    rectangularPath(ctx, [top[i], top[j], to, from]);
    ctx.fillStyle = shade(tone, light);
    ctx.fill();
    if (trim) {
      ctx.beginPath();
      ctx.moveTo(...top[i]);
      ctx.lineTo(...top[j]);
      ctx.strokeStyle = shade(trim, light);
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
  }
  rectangularPath(ctx, top);
  ctx.fillStyle = shade(cap, light);
  ctx.fill();
}

function roomEdges(map, room, [x, y, width, height]) {
  const doors = Object.entries(map.doors[room]).flatMap(([side, cells]) =>
    cells.map(cell => [cellEdge(cell), side]));
  const sides = new Map(doors);
  const edges = [];
  const runs = [
    { count: width, nx: 0, ny: -1, cell: i => [x + i, y] },
    { count: height, nx: 1, ny: 0, cell: i => [x + width - 1, y + i] },
    { count: width, nx: 0, ny: 1, cell: i => [x + i, y + height - 1] },
    { count: height, nx: -1, ny: 0, cell: i => [x, y + i] },
  ];
  for (const { count, nx, ny, cell } of runs) {
    let segment;
    for (let i = 0; i < count; i++) {
      const [cx, cy] = cell(i);
      const side = sides.get(cellEdge([cx, cy, cx + nx, cy + ny]));
      if (!side && segment) {
        if (nx) segment.h++;
        else segment.w++;
        continue;
      }
      const item = nx
        ? { x: cx - WALL_WIDTH / 2 - (nx < 0 ? 1 : 0), y: cy - 1, w: WALL_WIDTH, h: 1 }
        : { x: cx - 1, y: cy - WALL_WIDTH / 2 - (ny < 0 ? 1 : 0), w: 1, h: WALL_WIDTH };
      edges.push({ ...item, nx, ny, side, room });
      segment = side ? null : edges.at(-1);
    }
  }
  return edges;
}

function furnishingLayout(map, room, [x, y, width, height], assets) {
  const occupied = new Set(Object.values(map.doors[room]).flat().flatMap(([dx, dy, tx, ty]) =>
    [`${dx - x},${dy - y}`, `${2 * dx - tx - x},${2 * dy - ty - y}`]));
  const places = [];
  for (const [index, asset] of assets.entries()) {
    let best;
    for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
      for (let w = 1; w <= Math.min(2, width - col); w++) for (let h = 1; h <= Math.min(2, height - row); h++) {
        const cells = Array.from({ length: w * h }, (_, i) => `${col + i % w},${row + Math.floor(i / w)}`);
        if (cells.some(cell => occupied.has(cell))) continue;
        const distance = Math.hypot(col + w / 2 - width * (index ? 0.68 : 0.5), row + h / 2 - height * (index ? 0.3 : 0.52));
        const score = (w * h) * (index ? 1 : 3) - distance;
        if (!best || score > best.score) best = { col, row, w, h, cells, score };
      }
    }
    if (!best) continue;
    for (const cell of best.cells) occupied.add(cell);
    places.push({
      asset, x: x - 1 + best.col + best.w / 2, y: y - 1 + best.row + best.h / 2,
      width: Math.min(index ? 1.32 : 2.14, Math.min(best.w, best.h) + 0.28),
    });
  }
  return places;
}

function glow(ctx, x, y, radius, color, alpha) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, color + alpha);
  gradient.addColorStop(1, color + '00');
  ctx.fillStyle = gradient;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

function casinoRunners(map, ctx) {
  const footprints = Object.values(map.rooms);
  const inRoom = (x, y) => footprints.some(([rx, ry, w, h]) => x >= rx && x < rx + w && y >= ry && y < ry + h);
  for (const [x, y, tx, ty] of Object.values(map.doors.casino ?? {}).flat()) {
    const dx = tx - x;
    const dy = ty - y;
    let endX = tx;
    let endY = ty;
    while (endX > 1 && endX < map.width && endY > 1 && endY < map.height && !inRoom(endX, endY)) {
      endX += dx;
      endY += dy;
    }
    const length = Math.abs(endX - tx) + Math.abs(endY - ty);
    if (!length) continue;
    const left = dx ? Math.min(tx, endX - dx) - 1 : tx - 1.18;
    const top = dy ? Math.min(ty, endY - dy) - 1 : ty - 1.18;
    const w = dx ? length : 1.36;
    const h = dy ? length : 1.36;
    ctx.fillStyle = '#201d1c62';
    ctx.fillRect(left, top, w, h);
    ctx.strokeStyle = '#b592594a';
    ctx.lineWidth = 0.037;
    ctx.strokeRect(left + 0.07, top + 0.07, w - 0.14, h - 0.14);
    glow(ctx, tx - 0.5, ty - 0.5, 1.3, '#e9bc74', '29');
  }
}

function threshold(ctx, edge, open) {
  const { x, y, nx } = edge;
  const length = 0.84;
  const width = 0.27;
  const dx = nx ? x + edge.w / 2 - width / 2 : x + (1 - length) / 2;
  const dy = nx ? y + (1 - length) / 2 : y + edge.h / 2 - width / 2;
  ctx.fillStyle = '#181310';
  ctx.fillRect(dx, dy, nx ? width : length, nx ? length : width);
  ctx.strokeStyle = open ? '#e1b572' : '#764d49';
  ctx.lineWidth = 0.032;
  ctx.strokeRect(dx + 0.025, dy + 0.025, (nx ? width : length) - 0.05, (nx ? length : width) - 0.05);
  if (!open) return;
  glow(ctx, x + edge.w / 2, y + edge.h / 2, 0.71, rooms[edge.room].light, '60');
  ctx.fillStyle = '#eed193';
  ctx.fillRect(dx + width * 0.4, dy + width * 0.4, nx ? 0.045 : length - width * 0.8,
    nx ? length - width * 0.8 : 0.045);
}

function floorTile(ctx, key, fill, border, inset) {
  const [x, y] = xy(key).map(n => n - 1 + inset);
  const size = 1 - inset * 2;
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, size, size);
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = 0.035;
    ctx.strokeRect(x, y, size, size);
  }
}

export function boardEdges(map) {
  const edges = Object.entries(map.rooms).flatMap(([room, bounds]) => roomEdges(map, room, bounds));
  for (const [x, y, tx, ty] of map.walls) {
    const vertical = x !== tx;
    edges.push({
      x: vertical ? Math.min(x, tx) - WALL_WIDTH / 2 : x - 1,
      y: vertical ? y - 1 : Math.min(y, ty) - WALL_WIDTH / 2,
      w: vertical ? WALL_WIDTH : 1, h: vertical ? 1 : WALL_WIDTH, nx: 0, ny: 0,
    });
  }
  return [...edges, ...boundaryEdges(map)];
}

export function drawBoardHighlights(context, lit, legal = [], route = [], restrained = false) {
  for (const key of lit) floorTile(context, key, '#d5b174b8', '#ffeccbba', 0.025);
  for (const key of legal) {
    if (restrained) {
      const [x,y] = xy(key);
      context.fillStyle = '#d4c39670';
      context.fillRect(x - .525, y - .525, .05, .05);
    } else floorTile(context, key, '#5cc79821', '#a3e8b47f', 0.07);
  }
  for (const key of route) floorTile(context, key, '#9fe9b295', '#dbfbd9bb', 0.06);
  return lit.length + legal.length + route.length > 0;
}

export class BoardScene {
  constructor(map, canvas, invalidate) {
    this.map = map;
    this.canvas = canvas;
    this.context = canvas.getContext('2d', { alpha: true });
    this.ground = document.createElement('canvas');
    this.groundContext = this.ground.getContext('2d');
    this.images = new Map();
    this.edges = boardEdges(map);
    this.props = Object.entries(map.rooms).flatMap(([room, bounds]) =>
      furnishingLayout(map, room, bounds, rooms[room].props).map(prop => ({ ...prop, room })));
    this.thresholds = this.edges.filter(edge => edge.side);
    this.lighting = new BoardLighting(map, this.edges);
    this.roomArt = new Map();
    const loadRoomFallback = () => {
      for (const room of ['office', 'vault'].filter(id => map.rooms[id])) {
        this.roomArt.set(room, new RoomArt(room, map, canvas,
          this.thresholds.filter(edge => edge.room === room), this.lighting, invalidate));
      }
    };
    if (map.layout || map.width === 35 && map.height === 33) {
      this.headquarters = new HeadquartersArt(map, canvas, this.thresholds, this.lighting, invalidate, loadRoomFallback);
    } else {
      loadRoomFallback();
    }
    const textures = new Set(Object.values(rooms).map(room => room.floor).concat('marble'));
    for (const name of [...textures, ...new Set(this.props.map(prop => prop.asset))]) {
      const img = new Image();
      img.onload = () => {
        this.images.set(name, img);
        if (textures.has(name)) this.floor = null;
        invalidate();
      };
      img.src = '/tabletop/' + name + '.webp';
    }
  }

  disconnect() {
    this.headquarters?.disconnect();
    for (const art of this.roomArt.values()) art.disconnect();
  }

  enablePresentation(options) {
    return this.headquarters?.enablePresentation(options);
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    this.pixelRatio = Math.min(1.5, devicePixelRatio || 1);
    this.ground.width = this.canvas.width = Math.round(width * this.pixelRatio);
    this.ground.height = this.canvas.height = Math.round(height * this.pixelRatio);
    this.groundCamera = null;
  }

  createFloor() {
    const { width, height, rooms: bounds } = this.map;
    const floor = document.createElement('canvas');
    const pixelsPerTile = 52;
    floor.width = width * pixelsPerTile;
    floor.height = height * pixelsPerTile;
    const ctx = floor.getContext('2d', { alpha: Boolean(this.map.walkable) });
    ctx.scale(pixelsPerTile, pixelsPerTile);
    const texture = (name, x, y, w, h, opacity) => {
      const image = this.images.get(name);
      if (!image) return;
      const pattern = ctx.createPattern(image, 'repeat');
      pattern.setTransform(new DOMMatrix().scale(4.3 / image.width));
      ctx.globalAlpha = opacity;
      ctx.fillStyle = pattern;
      ctx.fillRect(x, y, w, h);
      ctx.globalAlpha = 1;
    };
    ctx.fillStyle = '#30302e';
    ctx.fillRect(0, 0, width, height);
    texture('marble', 0, 0, width, height, 0.54);
    casinoRunners(this.map, ctx);
    ctx.strokeStyle = '#af895655';
    ctx.lineWidth = 0.055;
    ctx.strokeRect(0.38, 0.38, width - 0.76, height - 0.76);
    ctx.fillStyle = '#0c0e0d87';
    ctx.fillRect(0, 0, width, 0.3);
    ctx.fillRect(0, height - 0.3, width, 0.3);
    ctx.fillRect(0, 0, 0.3, height);
    ctx.fillRect(width - 0.3, 0, 0.3, height);
    for (const [room, [col, row, w, h]] of Object.entries(bounds)) {
      const x = col - 1;
      const y = row - 1;
      const style = rooms[room];
      ctx.fillStyle = style.tone;
      ctx.fillRect(x, y, w, h);
      texture(style.floor, x, y, w, h, room === 'casino' ? 0.8 : 0.58);
      ctx.strokeStyle = '#c3a16e70';
      ctx.lineWidth = 0.042;
      ctx.strokeRect(x + 0.28, y + 0.28, w - 0.56, h - 0.56);
      glow(ctx, x + w / 2, y + h / 2, Math.max(w, h) * 0.71, style.light, '44');
    }
    ctx.beginPath();
    for (let x = 1; x < width; x++) {
      ctx.moveTo(x, 1);
      ctx.lineTo(x, height - 1);
    }
    for (let y = 1; y < height; y++) {
      ctx.moveTo(1, y);
      ctx.lineTo(width - 1, y);
    }
    ctx.lineWidth = 0.018;
    ctx.strokeStyle = '#b8bbb22e';
    ctx.stroke();
    if (this.map.walkable) {
      ctx.globalCompositeOperation = 'destination-in';
      ctx.beginPath();
      for (const tile of this.map.walkable) {
        const [x,y] = xy(tile);
        ctx.rect(x - 1, y - 1, 1, 1);
      }
      ctx.fill();
    }
    return floor;
  }

  drawGround(camera, routing, doorStates, groundKey) {
    const ctx = this.groundContext;
    const { width, height } = this.map;
    const ratio = this.pixelRatio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    if (!this.map.walkable) box(ctx, camera, { x: -0.22, y: -0.22, w: width + 0.44, h: height + 0.44 }, -0.65, -0.04, '#72644f', '#544b3e', 0.67);
    if (!this.map.walkable) box(ctx, camera, { x: -0.09, y: -0.09, w: width + 0.18, h: height + 0.18 }, -0.17, 0, '#18201c');
    ctx.save();
    ctx.transform(...camera.matrix);
    ctx.drawImage(this.floor, 0, 0, width, height);
    for (const edge of this.thresholds) threshold(ctx, edge, edgeOpen(edge, routing, doorStates));
    ctx.restore();
    this.groundCamera = camera.matrix;
    this.groundRouting = groundKey;
    this.groundFloor = this.floor;
  }

  draw(camera, view, route, walking, lantern, heading, time, frame) {
    const ctx = this.context;
    const { width, height } = this.map;
    const ratio = this.pixelRatio;
    const concurrent = view.rulesVersion === 3;
    const powered = new Set(view.lights?.powered ?? []);
    const power = concurrent && view.me.floor === 'L0' ? {
      quadrants: { NW: powered.has('vault'), NE: powered.has('high'), SW: powered.has('workshop'), SE: powered.has('back') },
      rooms: {},
    } : view.power ?? null;
    const emergency = concurrent && view.me.floor === 'L0' && view.status !== 'pre' ? view.status : null;
    const underground = view.undergroundLighting ?? null;
    const gateEdges = visibleGateEdges(view.gates);
    const groundKey = JSON.stringify([view.routing, view.doorStates, view.gates]);
    const lit = view.lights?.tiles ?? [];
    const vision = view.me.vision;
    const lightTime = !vision || vision.kind === 'lantern' ? time : 0;
    const lightStamp = JSON.stringify([lantern, heading, view.routing, lightTime, power, vision, lit, groundKey, emergency, underground]);
    if (this.lightStamp !== lightStamp) {
      this.lighting.setEnvironment(power, lit, emergency, underground);
      this.lighting.update(lantern, vision?.heading ?? heading, view.routing, lightTime, vision, view.doorStates, gateEdges);
      this.lightStamp = lightStamp;
    }
    const legal = concurrent ? Object.keys(view.me.destinations).filter(tile => view.me.destinations[tile] <= 5) :
      walking ? [] : Object.keys(view.me.routes);
    const drawHighlights = target => drawBoardHighlights(target, lit, legal, route, concurrent);
    const size = [this.width, this.height, this.canvas.width, this.canvas.height];
    const highlightKey = JSON.stringify([lit, legal, route]);
    if (this.headquarters?.draw(ctx, camera, size, view.routing, lightStamp, highlightKey, drawHighlights, { ...frame, doorStates: view.doorStates, gateEdges, groundKey })) return true;
    this.floor ??= this.createFloor();
    const cameraChanged = camera.matrix.some((value, index) => value !== this.groundCamera?.[index]);
    if (cameraChanged || this.groundRouting !== groundKey || this.groundFloor !== this.floor) {
      this.drawGround(camera, view.routing, view.doorStates, groundKey);
    }
    if (cameraChanged || this.layerKey !== groundKey) {
      this.layerKey = groundKey;
      const closedGates = gateEdges.filter(edge => ['closed', 'opening', 'manual override'].includes(edge.state));
      this.layers = [...[...this.edges, ...closedGates].map(edge => ({ edge, x: edge.x + edge.w / 2, y: edge.y + edge.h / 2 })),
        ...this.props.map(prop => ({ prop, x: prop.x, y: prop.y }))];
      for (const layer of this.layers) layer.depth = camera.point(layer.x, layer.y)[1];
      this.layers.sort((a, b) => a.depth - b.depth);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.drawImage(this.ground, 0, 0);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.save();
    ctx.transform(...camera.matrix);
    ctx.save();
    if (this.map.walkable) {
      this.walkableClip ??= new Path2D();
      if (!this.clipReady) {
        for (const key of this.map.walkable) {
          const [x,y] = xy(key);
          this.walkableClip.rect(x - 1, y - 1, 1, 1);
        }
        this.clipReady = true;
      }
      ctx.clip(this.walkableClip);
    }
    this.lighting.draw(ctx, width, height);
    ctx.restore();
    drawHighlights(ctx);
    ctx.restore();

    for (const { edge, prop, x, y } of this.layers) {
      if (this.roomArt.get(edge?.room ?? prop?.room)?.renderer) continue;
      if (prop) {
        this.drawProp(ctx, camera, prop);
        continue;
      }
      const light = Math.max(this.lighting.sample(x - 0.13, y), this.lighting.sample(x + 0.13, y),
        this.lighting.sample(x, y - 0.13), this.lighting.sample(x, y + 0.13));
      const brightness = (edge.room ? 0.49 : 0.32) + light * 0.5;
      const height = edge.room === 'casino' ? 0.23 : 0.32 + 0.55 * (1 - (camera.sin * edge.nx + camera.cos * edge.ny)) / 2;
      if (edge.side && edgeOpen(edge, view.routing, view.doorStates)) {
        const foot = edge.nx ? { w: edge.w + 0.06, h: 0.12 } : { w: 0.12, h: edge.h + 0.06 };
        for (const end of [0, 1]) box(ctx, camera, {
          x: edge.x + (edge.nx ? -0.03 : end * (edge.w - foot.w)),
          y: edge.y + (edge.nx ? end * (edge.h - foot.h) : -0.03), ...foot,
        }, 0, 0.29, '#ae8958', '#d3ad76', brightness);
      } else {
        box(ctx, camera, edge, 0, edge.side ? height * 0.65 : height, edge.side ? '#775050' : '#5c4d3a', '#a1855b', brightness);
      }
    }
    for (const art of this.roomArt.values()) {
      art.draw(ctx, camera, size, view.routing, lightStamp, highlightKey, drawHighlights);
    }
  }

  drawProp(ctx, camera, prop) {
    const img = this.images.get(prop.asset);
    if (!img) return;
    const [x, y] = camera.point(prop.x, prop.y);
    const width = prop.width * camera.scale;
    const height = width * img.height / img.width;
    ctx.fillStyle = '#07090874';
    ctx.beginPath();
    ctx.ellipse(x, y - 1, width * 0.48, width * 0.19, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.46 + this.lighting.sample(prop.x, prop.y) * 0.53;
    ctx.drawImage(img, x - width / 2, y - height, width, height);
    ctx.globalAlpha = 1;
  }
}
