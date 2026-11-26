const assets = {
  office: { folder: 'back-office', aperture: ['A:3,0,3,-1', 'B:0,2,-1,2', 'B:5,2,6,2'] },
  vault: { folder: 'vault', aperture: ['A:5,2,6,2', 'B:3,4,3,5'] },
};

export function matchesRoomAsset(map, room) {
  const bounds = map.rooms[room];
  const asset = assets[room];
  if (!asset || !bounds || bounds[2] !== 6 || bounds[3] !== 5 || !map.doors[room]) return false;
  const [x, y] = bounds;
  const actual = Object.entries(map.doors[room]).flatMap(([side, list]) =>
    list.map(([a, b, c, d]) => `${side}:${a - x},${b - y},${c - x},${d - y}`)).sort();
  return actual.length === asset.aperture.length && asset.aperture.every((door, i) => door === actual[i]);
}

export class RoomArt {
  constructor(room, map, canvas, doors, lighting, invalidate) {
    this.abort = new AbortController();
    canvas.dataset[room] = 'fallback';
    if (!matchesRoomAsset(map, room)) return;
    const fail = () => {
      if (this.abort.signal.aborted) return;
      this.renderer?.dispose();
      this.renderer = null;
      canvas.dataset[room] = 'fallback';
      invalidate();
    };
    this.fail = fail;
    import('/generated/room-scene.js')
      .then(({ loadRoom }) => loadRoom(`/tabletop/${assets[room].folder}/`, map.rooms[room], doors, map, lighting,
        fail, this.abort.signal))
      .then(renderer => {
        if (!renderer || this.abort.signal.aborted) return;
        this.renderer = renderer;
        canvas.dataset[room] = 'model';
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
