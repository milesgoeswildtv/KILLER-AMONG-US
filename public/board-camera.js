const ELEVATION = 30 * Math.PI / 180;
const INITIAL_HEADING = 45 * Math.PI / 180;
const PERIMETER_ALLOWANCE = 1.65;
const QUARTER_TURN = Math.PI / 2;
const TURN_TIME = 300;
const FOLLOW_TIME = 54;
const CELLS_ACROSS = 12;
const MAX_BOARD_DEPTH = 19;
const PAWN_INSET = 1.30;
const UPRIGHT_INSET = 2.1;
const MAX_PERIMETER_BIAS = 1.25;

export const cellCenter = key => key.split(',').map(value => Number(value) - 0.5);

export function projection(angle, scale, focus, width, height, elevation = ELEVATION) {
  const tilt = Math.sin(elevation);
  const heightFactor = Math.cos(elevation);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const a = scale * cos;
  const b = scale * tilt * sin;
  const c = -scale * sin;
  const d = scale * tilt * cos;
  const e = width / 2 - a * focus[0] - c * focus[1];
  const f = height / 2 - b * focus[0] - d * focus[1];
  const det = a * d - b * c;
  return {
    matrix: [a, b, c, d, e, f],
    scale, sin, cos,
    point(x, y, z = 0) {
      return [a * x + c * y + e, b * x + d * y + f - z * scale * heightFactor];
    },
    ground(x, y) {
      return [(d * (x - e) - c * (y - f)) / det, (a * (y - f) - b * (x - e)) / det];
    },
  };
}

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

export class BoardCamera {
  constructor(map) {
    this.map = map;
    this.cellsAcross = CELLS_ACROSS;
    this.elevation = ELEVATION;
    this.angle = INITIAL_HEADING;
    this.heading = INITIAL_HEADING;
    this.width = 1;
    this.height = 1;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
  }

  follow(point, now, snap) {
    const elapsed = Math.max(0, now - (this.lastSample ?? now));
    const remaining = Math.exp(-elapsed / FOLLOW_TIME);
    this.lastSample = now;
    if (snap || !this.anchor ||
      Math.hypot(point[0] - this.anchor[0], point[1] - this.anchor[1]) * remaining < 0.02) {
      this.anchor = point;
      return false;
    }
    this.anchor = point.map((value, axis) => value + (this.anchor[axis] - value) * remaining);
    return true;
  }

  get transform() {
    const tilt = Math.sin(this.elevation);
    const scale = Math.max(this.width / this.cellsAcross, this.height / (MAX_BOARD_DEPTH * tilt));
    const halfX = this.width / (2 * scale);
    const halfZ = this.height / (2 * scale * tilt);
    const { width, height } = this.map;
    const [x, z] = this.anchor ?? [width / 2, height / 2];
    const cos = Math.cos(this.angle);
    const sin = Math.sin(this.angle);
    const extentX = clamp(Math.abs(cos) * halfX + Math.abs(sin) * halfZ - PERIMETER_ALLOWANCE, 0, width / 2);
    const extentZ = clamp(Math.abs(sin) * halfX + Math.abs(cos) * halfZ - PERIMETER_ALLOWANCE, 0, height / 2);
    const dx = clamp(x, extentX, width - extentX) - x;
    const dz = clamp(z, extentZ, height - extentZ) - z;
    // Bias slightly toward the interior at the edge. Never push the player
    // to the side of the viewport just to hide the building perimeter.
    const safeX = Math.min(MAX_PERIMETER_BIAS, Math.max(0, halfX - PAWN_INSET));
    const safeZ = Math.min(MAX_PERIMETER_BIAS, Math.max(0, halfZ - UPRIGHT_INSET));
    const u = clamp(dx * cos - dz * sin, -safeX, safeX);
    const v = clamp(dx * sin + dz * cos, -safeZ, safeZ);
    const focus = [x + u * cos + v * sin, z - u * sin + v * cos];
    return projection(this.angle, scale, focus, this.width, this.height, this.elevation);
  }

  turn(direction, now, reducedMotion) {
    this.heading += direction * QUARTER_TURN;
    this.rotation = { from: this.angle, started: now };
    if (reducedMotion) this.step(now + TURN_TIME);
  }

  step(now) {
    if (!this.rotation) return false;
    const { from, started } = this.rotation;
    const progress = clamp((now - started) / TURN_TIME, 0, 1);
    const ease = progress * progress * (3 - 2 * progress);
    this.angle = from + (this.heading - from) * ease;
    if (progress === 1) {
      this.angle = this.heading % (2 * Math.PI);
      this.heading = this.angle;
      this.rotation = null;
    }
    return Boolean(this.rotation);
  }
}
