const aperture = ['A:3,0,3,-1', 'B:0,2,-1,2', 'B:5,2,6,2'];

export function matchesOfficeAsset(map) {
  const bounds = map.rooms.office;
  if (!bounds || bounds[2] !== 6 || bounds[3] !== 5 || !map.doors.office) return false;
  const [x, y] = bounds;
  const actual = Object.entries(map.doors.office).flatMap(([side, list]) =>
    list.map(([a, b, c, d]) => `${side}:${a - x},${b - y},${c - x},${d - y}`)).sort();
  return actual.length === aperture.length && aperture.every((door, i) => door === actual[i]);
}

export class OfficeArt {
  constructor(map, canvas, doors, lighting, invalidate) {
    this.abort = new AbortController();
    canvas.dataset.office = 'fallback';
    if (!matchesOfficeAsset(map)) return;
    const fail = () => {
      if (this.abort.signal.aborted) return;
      this.renderer?.dispose();
      this.renderer = null;
      canvas.dataset.office = 'fallback';
      invalidate();
    };
    this.fail = fail;
    import('/generated/office-scene.js')
      .then(({ loadOffice }) => loadOffice(map.rooms.office, doors, map, lighting, fail, this.abort.signal))
      .then(renderer => {
        if (!renderer || this.abort.signal.aborted) return;
        this.renderer = renderer;
        canvas.dataset.office = 'model';
        invalidate();
      })
      .catch(fail);
  }

  draw(...args) {
    try {
      this.renderer?.draw(...args);
    } catch {
      this.fail();
    }
  }

  disconnect() {
    this.abort.abort();
    this.renderer = null;
  }
}
