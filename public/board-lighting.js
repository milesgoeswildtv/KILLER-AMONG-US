const SAMPLES = 7;
const REACH = 6;
const ROOM_SHADOW = 153;
const HALL_SHADOW = 222;
const FLOOD_SHADOW = 45;

function field(width, height, color) {
  const texture = document.createElement('canvas');
  texture.width = width;
  texture.height = height;
  const context = texture.getContext('2d');
  const pixels = context.createImageData(width, height);
  for (let i = 0; i < pixels.data.length; i += 4) pixels.data.set(color, i);
  return { texture, context, pixels };
}

function stopsRay(walls, ox, oy, dx, dy) {
  for (const wall of walls) {
    const along = wall.vertical ? dx : dy;
    if (Math.abs(along) < 0.0001) continue;
    const t = (wall.line - (wall.vertical ? ox : oy)) / along;
    if (t < 0.015 || t > 0.99) continue;
    const crossing = wall.vertical ? oy + dy * t : ox + dx * t;
    if (crossing >= wall.start && crossing <= wall.end) return true;
  }
  return false;
}

function lightingWall({ x, y, w, h, side, room }) {
  return w < h ? { vertical: true, line: x + w / 2, start: y, end: y + h, side, room } :
    { vertical: false, line: y + h / 2, start: x, end: x + w, side, room };
}

export class BoardLighting {
  constructor(map, edges) {
    this.map = map;
    this.columns = map.width * SAMPLES;
    this.rows = map.height * SAMPLES;
    this.dark = field(this.columns, this.rows, [3, 7, 11]);
    this.warm = field(this.columns, this.rows, [247, 191, 119]);
    this.ambient = new Uint8Array(this.columns * this.rows).fill(HALL_SHADOW);
    this.light = new Uint8Array(this.ambient.length);
    for (const [x, y, width, height] of Object.values(map.rooms)) {
      for (let row = (y - 1) * SAMPLES; row < (y - 1 + height) * SAMPLES; row++) {
        this.ambient.fill(ROOM_SHADOW, row * this.columns + (x - 1) * SAMPLES,
          row * this.columns + (x - 1 + width) * SAMPLES);
      }
    }
    this.baseAmbient = this.ambient.slice();
    for (const [i, alpha] of this.ambient.entries()) this.dark.pixels.data[i * 4 + 3] = alpha;
    this.dark.context.putImageData(this.dark.pixels, 0, 0);
    this.walls = edges.map(lightingWall);
  }

  setEnvironment(power, lit, emergency, underground) {
    const key = JSON.stringify([power, lit, emergency, underground]);
    if (key === this.environmentKey) return;
    this.environmentKey = key;
    this.ambient.set(this.baseAmbient);
    if (underground) this.ambient.fill(({ powered: 199, emergency: 229, blackout: 249 })[underground]);
    const hue = emergency === 'survivor' ? [6, 17, 13] :
      emergency === 'killer' || underground === 'emergency' ? [21, 6, 9] : [3, 7, 11];
    for (let i = 0; i < this.dark.pixels.data.length; i += 4) this.dark.pixels.data.set(hue, i);
    if (emergency) for (const [x,y,w,h] of Object.values(this.map.rooms)) {
      for (let row = (y - 1) * SAMPLES; row < (y - 1 + h) * SAMPLES; row++) {
        for (let col = (x - 1) * SAMPLES; col < (x - 1 + w) * SAMPLES; col++) {
          this.dark.pixels.data.set([3,7,11], (row * this.columns + col) * 4);
        }
      }
    }
    if (power) {
      const { NW, NE, SW, SE } = power.quadrants;
      const smooth = amount => {
        const t = Math.max(0, Math.min(1, amount));
        return t * t * (3 - 2 * t);
      };
      const transition = SAMPLES * 5;
      for (let row = 0; row < this.rows; row++) {
        const y = smooth((row - this.rows / 2) / transition + .5);
        for (let col = 0; col < this.columns; col++) {
          const x = smooth((col - this.columns / 2) / transition + .5);
          const level = (1-y) * ((NW ? 1-x : 0) + (NE ? x : 0)) + y * ((SW ? 1-x : 0) + (SE ? x : 0));
          this.ambient[row * this.columns + col] *= 1 - .56 * level;
        }
      }
      for (const [room, [x, y, width, height]] of Object.entries(this.map.rooms)) {
        const roomPower = power.rooms[room];
        if (!roomPower) continue;
        const shadow = Math.round(ROOM_SHADOW * (1 - .56 * roomPower.percent / 100));
        for (let row = (y-1) * SAMPLES; row < (y-1+height) * SAMPLES; row++) {
          this.ambient.fill(shadow, row * this.columns + (x-1)*SAMPLES, row * this.columns + (x-1+width)*SAMPLES);
        }
      }
    }
    // Flood Lights affect the environment on the same tiles the server lights.
    // Rebuilding from baseAmbient also restores the shadows when a wing expires.
    for (const tile of lit) {
      const [col, row] = tile.split(',').map(Number);
      for (let y = (row - 1) * SAMPLES; y < row * SAMPLES; y++) {
        this.ambient.fill(FLOOD_SHADOW, y * this.columns + (col - 1) * SAMPLES, y * this.columns + col * SAMPLES);
      }
    }
    for (const [i, alpha] of this.ambient.entries()) {
      this.dark.pixels.data[i*4+3] = alpha;
      this.warm.pixels.data[i*4+3] = 0;
    }
    this.light.fill(0);
    for (const layer of [this.dark, this.warm]) layer.context.putImageData(layer.pixels, 0, 0);
    this.previous = null;
  }

  update([x, y], [fx, fy], routing, time, vision, doorStates, gates = []) {
    const range = vision?.reach ?? REACH;
    const left = Math.max(0, Math.floor((x - range) * SAMPLES));
    const top = Math.max(0, Math.floor((y - range) * SAMPLES));
    const right = Math.min(this.columns, Math.ceil((x + range) * SAMPLES));
    const bottom = Math.min(this.rows, Math.ceil((y + range) * SAMPLES));
    const dirty = this.previous
      ? [Math.min(left, this.previous[0]), Math.min(top, this.previous[1]),
        Math.max(right, this.previous[2]), Math.max(bottom, this.previous[3])]
      : [left, top, right, bottom];
    this.previous = [left, top, right, bottom];

    const mechanical = gates.filter(gate => ['closed', 'opening', 'manual override'].includes(gate.state)).map(lightingWall);
    const walls = [...this.walls, ...mechanical].filter(wall => {
      if (wall.side && doorStates?.[wall.room] !== false &&
        (wall.side === 'both' || wall.side === routing || routing === 'all')) return false;
      const line = wall.vertical ? x : y;
      const along = wall.vertical ? y : x;
      return Math.abs(wall.line - line) < range && wall.end >= along - range && wall.start <= along + range;
    });
    const strength = 0.985 + 0.010 * Math.sin(time / 413) + 0.004 * Math.sin(time / 151);
    const dark = this.dark.pixels.data;
    const warm = this.warm.pixels.data;
    for (let row = dirty[1]; row < dirty[3]; row++) {
      const dy = (row + 0.5) / SAMPLES - y;
      for (let col = dirty[0]; col < dirty[2]; col++) {
        const dx = (col + 0.5) / SAMPLES - x;
        const i = row * this.columns + col;
        const square = dx * dx + dy * dy;
        let value = 0;
        if (square < range * range) {
          const distance = Math.sqrt(square);
          const nx = dx / Math.max(distance, 0.01);
          const ny = dy / Math.max(distance, 0.01);
          const facing = nx * fx + ny * fy;
          const reach = vision?.kind === 'beam' || vision?.kind === 'downed' ? range :
            range * (4.55 + 0.88 * facing + 0.26 * (3 * ny - 4 * ny ** 3) + 0.26 * (nx * nx - ny * ny)) / REACH;
          const insideBeam = vision?.kind !== 'beam' || !distance || facing >= vision.cone;
          const edge = insideBeam ? Math.max(0, 1 - distance / reach) : 0;
          if (edge) {
            value = strength * edge * edge * (3 - 2 * edge);
            if (stopsRay(walls, x, y, dx, dy)) {
              // Rays slightly apart soften the hard edge cast by a door jamb.
              const sideX = -ny * 0.23;
              const sideY = nx * 0.23;
              const leftBlocked = stopsRay(walls, x + sideX, y + sideY, dx - sideX, dy - sideY);
              const rightBlocked = stopsRay(walls, x - sideX, y - sideY, dx + sideX, dy + sideY);
              value *= (2 - Number(leftBlocked) - Number(rightBlocked)) * 0.24;
            }
          }
        }
        this.light[i] = value * 255;
        dark[i * 4 + 3] = this.ambient[i] * (1 - value);
        warm[i * 4 + 3] = 49 * value * value;
      }
    }
    for (const layer of [this.dark, this.warm]) {
      layer.context.putImageData(layer.pixels, 0, 0, dirty[0], dirty[1], dirty[2] - dirty[0], dirty[3] - dirty[1]);
    }
  }

  sample(x, y) {
    const col = Math.max(0, Math.min(this.columns - 1, Math.floor(x * SAMPLES)));
    const row = Math.max(0, Math.min(this.rows - 1, Math.floor(y * SAMPLES)));
    const index = row * this.columns + col;
    return Math.max(this.light[index] / 255, 1 - this.ambient[index] / this.baseAmbient[index]);
  }

  draw(context, width, height) {
    context.drawImage(this.dark.texture, 0, 0, width, height);
    context.drawImage(this.warm.texture, 0, 0, width, height);
  }
}
