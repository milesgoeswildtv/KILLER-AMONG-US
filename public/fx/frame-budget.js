const SCALES = [1, .85, .72, .6, .5];
const MAX_SAMPLE_GAP_MS = 12_000;

// The CSS viewport and projection never change. Only the raster budget does.
export class PreviewFrameBudget {
  constructor() { this.reset(); }

  reset() {
    this.level = 0;
    this.stableWindows = 0;
  }

  get scale() { return SCALES[this.level]; }

  observe(frameMs, frameRate) {
    if (!Number.isFinite(frameMs) || frameMs <= 0 || frameMs >= MAX_SAMPLE_GAP_MS ||
        !Number.isFinite(frameRate) || frameRate <= 0) return;
    const budget = 1000 / frameRate;
    const ratio = frameMs / budget;
    if (ratio > 1.25) {
      // Large misses should avoid drawing several more oversized frames just
      // to step through every tier. A slow scene still retains the minimum.
      const step = ratio >= 2.5 ? 2 : 1;
      this.level = Math.min(SCALES.length - 1, this.level + step);
      this.stableWindows = 0;
    } else if (ratio <= 1.08) {
      // The frame scheduler caps playback, so a healthy scene can recover at
      // about one frame budget. Require sustained pacing before moving up.
      if (++this.stableWindows >= 6) {
        this.level = Math.max(0, this.level - 1);
        this.stableWindows = 0;
      }
    } else {
      this.stableWindows = 0;
    }
  }
}
