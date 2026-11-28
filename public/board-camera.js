const TILT = 0.64;
const HEIGHT = Math.sqrt(1 - TILT ** 2);
const QUARTER_TURN = Math.PI / 2;
const DEFAULT_ANGLE = -Math.PI / 5;
const TURN_TIME = 300;

export const cellCenter = key => key.split(',').map(value => Number(value) - 0.5);

export function projection(angle, scale, focus, width, height) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const a = scale * cos;
  const b = scale * TILT * sin;
  const c = -scale * sin;
  const d = scale * TILT * cos;
  const e = width / 2 - a * focus[0] - c * focus[1];
  const f = height / 2 - b * focus[0] - d * focus[1];
  const det = a * d - b * c;
  return {
    matrix: [a, b, c, d, e, f],
    scale, sin, cos,
    point(x, y, z = 0) {
      return [a * x + c * y + e, b * x + d * y + f - z * scale * HEIGHT];
    },
    ground(x, y) {
      return [(d * (x - e) - c * (y - f)) / det, (a * (y - f) - b * (x - e)) / det];
    },
  };
}

const clamp = (n, low, high) => Math.min(high, Math.max(low, n));

export class BoardCamera {
  constructor(map) {
    this.map = map;
    this.angle = DEFAULT_ANGLE;
    this.heading = DEFAULT_ANGLE;
    this.focus = [map.width / 2, map.height / 2];
    this.zoom = 1;
    this.width = 1;
    this.height = 1;
    this.baseScale = 1;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    const { width: columns, height: rows } = this.map;
    // The diagonal is an upper bound for every angle during a turn. Fit stays
    // stable throughout the turn instead of resizing the board as it rotates.
    const diagonal = Math.hypot(columns + 0.5, rows + 0.5);
    this.baseScale = Math.max(1, Math.min((width - 26) / diagonal, (height - 36) / (diagonal * TILT + 2)));
  }

  get transform() {
    return projection(this.angle, this.baseScale * this.zoom, this.focus, this.width, this.height);
  }

  fit() {
    this.focus = [this.map.width / 2, this.map.height / 2];
    this.zoom = 1;
  }

  center(key) {
    this.focus = cellCenter(key);
    this.zoom = Math.max(this.zoom, Math.min(3.4, 32 / this.baseScale));
  }

  moveAnchor(from, to, factor = 1) {
    const before = this.transform.ground(...from);
    this.zoom = clamp(this.zoom * factor, 0.75, 4.5);
    const after = this.transform.ground(...to);
    this.focus = [
      clamp(this.focus[0] + before[0] - after[0], -2, this.map.width + 2),
      clamp(this.focus[1] + before[1] - after[1], -2, this.map.height + 2),
    ];
  }

  turn(direction, now, reducedMotion) {
    this.heading += direction * QUARTER_TURN;
    if (reducedMotion) {
      this.rotation = null;
      this.angle = this.heading;
    } else {
      this.rotation = { from: this.angle, started: now };
    }
  }

  step(now) {
    if (!this.rotation) return false;
    const { from, started } = this.rotation;
    const progress = clamp((now - started) / TURN_TIME, 0, 1);
    const ease = progress * progress * (3 - 2 * progress);
    this.angle = from + (this.heading - from) * ease;
    if (progress === 1) {
      this.angle %= 2 * Math.PI;
      this.heading = this.angle;
      this.rotation = null;
    }
    return Boolean(this.rotation);
  }
}
