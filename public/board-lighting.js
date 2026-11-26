const SAMPLES = 7;
const REACH = 6;
const ROOM_SHADOW = 153;
const HALL_SHADOW = 222;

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

export class BoardLighting {
  constructor(map, edges) {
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
    for (const [i, alpha] of this.ambient.entries()) this.dark.pixels.data[i * 4 + 3] = alpha;
    this.dark.context.putImageData(this.dark.pixels, 0, 0);
    this.walls = edges.map(({ x, y, w, h, side }) => w < h
      ? { vertical: true, line: x + w / 2, start: y, end: y + h, side }
      : { vertical: false, line: y + h / 2, start: x, end: x + w, side });
  }

  update([x, y], [fx, fy], routing, time) {
    const left = Math.max(0, Math.floor((x - REACH) * SAMPLES));
    const top = Math.max(0, Math.floor((y - REACH) * SAMPLES));
    const right = Math.min(this.columns, Math.ceil((x + REACH) * SAMPLES));
    const bottom = Math.min(this.rows, Math.ceil((y + REACH) * SAMPLES));
    const dirty = this.previous
      ? [Math.min(left, this.previous[0]), Math.min(top, this.previous[1]),
        Math.max(right, this.previous[2]), Math.max(bottom, this.previous[3])]
      : [left, top, right, bottom];
    this.previous = [left, top, right, bottom];

    const walls = this.walls.filter(wall => {
      if (wall.side === 'both' || wall.side === routing) return false;
      const line = wall.vertical ? x : y;
      const along = wall.vertical ? y : x;
      return Math.abs(wall.line - line) < REACH && wall.end >= along - REACH && wall.start <= along + REACH;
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
        if (square < REACH * REACH) {
          const distance = Math.sqrt(square);
          const nx = dx / Math.max(distance, 0.01);
          const ny = dy / Math.max(distance, 0.01);
          const facing = nx * fx + ny * fy;
          const reach = 4.55 + 0.88 * facing + 0.26 * (3 * ny - 4 * ny ** 3) + 0.26 * (nx * nx - ny * ny);
          const edge = Math.max(0, 1 - distance / reach);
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
    return this.light[row * this.columns + col] / 255;
  }

  draw(context, width, height) {
    context.drawImage(this.dark.texture, 0, 0, width, height);
    context.drawImage(this.warm.texture, 0, 0, width, height);
  }
}
