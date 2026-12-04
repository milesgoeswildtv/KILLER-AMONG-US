import {
  BoxGeometry, CanvasTexture, CylinderGeometry, InstancedMesh, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, PlaneGeometry, SRGBColorSpace,
} from 'three';

const FRAME_OFFSET = .54;
const CASING_HEIGHT = .595;

export function fixedPartitionRuns(walls) {
  const lines = new Map();
  for (const [x, z, toX, toZ] of walls) {
    const eastWest = z !== toZ;
    const axis = eastWest ? Math.min(z, toZ) : Math.min(x, toX);
    const along = (eastWest ? x : z) - 1;
    const key = `${eastWest}:${axis}`;
    if (!lines.has(key)) lines.set(key, { eastWest, axis, tiles: [] });
    lines.get(key).tiles.push(along);
  }
  return [...lines.values()].flatMap(({ eastWest, axis, tiles }) => {
    const runs = [];
    for (const tile of tiles.sort((a, b) => a - b)) {
      const last = runs.at(-1);
      if (last?.end === tile) last.end++;
      else runs.push({ eastWest, axis, start: tile, end: tile + 1 });
    }
    return runs;
  });
}

export function addCirculationArchitecture(scene, map, resources, shade) {
  const steel = new MeshStandardMaterial({ color: 0x33383a, roughness: .68, metalness: .51 });
  const iron = new MeshStandardMaterial({ color: 0x171619, roughness: .78, metalness: .42 });
  const antique = new MeshStandardMaterial({ color: 0x806043, roughness: .49, metalness: .64 });
  const copper = new MeshStandardMaterial({ color: 0x855241, roughness: .52, metalness: .68 });
  const amber = new MeshStandardMaterial({ color: 0xf0ad60, emissive: 0xe4661d, emissiveIntensity: 1.6, roughness: .38 });
  const signal = new MeshStandardMaterial({ color: 0xbb3a28, emissive: 0xb51910, emissiveIntensity: 1.4 });
  const blue = new MeshStandardMaterial({ color: 0x79b5d2, emissive: 0x225da4, emissiveIntensity: 1.2 });
  const paint = new MeshStandardMaterial({ color: 0x907239, roughness: .84 });
  const materials = [steel, iron, antique, copper, amber, signal, blue, paint];
  for (const material of materials) {
    resources.materials.add(material);
    shade(material);
  }

  const box = new BoxGeometry(1, 1, 1);
  const tube = new CylinderGeometry(.5, .5, 1, 8);
  resources.geometries.add(box);
  resources.geometries.add(tube);
  const boxes = new Map();
  const tubes = new Map();
  const deckMarks = new Map();
  const shapes = (store, material, data) => {
    if (!store.has(material)) store.set(material, []);
    store.get(material).push(data);
  };
  const block = (m, x, y, z, w, h, d, yaw = 0) =>
    shapes(boxes, m, { at: [x,y,z], size: [w,h,d], yaw });
  const pipe = (m, x, y, z, diameter, length, eastWest) =>
    shapes(tubes, m, { at: [x,y,z], size: [diameter,length,diameter], yaw: eastWest ? Math.PI / 2 : 0 });

  const runBlock = (m, run, at, cross, y, length, height, thickness) => {
    const { eastWest, axis } = run;
    block(m, eastWest ? at : axis + cross, y, eastWest ? axis + cross : at,
      eastWest ? length : thickness, height, eastWest ? thickness : length);
  };
  for (const run of fixedPartitionRuns(map.walls)) {
    const span = run.end - run.start;
    const middle = run.start + span / 2;
    runBlock(iron, run, middle, 0, .292, span, .584, .116);
    runBlock(steel, run, middle, 0, .065, span, .13, .14);
    runBlock(steel, run, middle, 0, CASING_HEIGHT - .024, span, .048, .14);
    for (const side of [-1, 1]) {
      runBlock(antique, run, middle, side * .059, .448, span, .021, .019);
      for (const y of [.20,.262]) {
        pipe(y < .25 ? steel : copper, run.eastWest ? middle : run.axis + side * .059, y,
          run.eastWest ? run.axis + side * .059 : middle, .020, span - .06, run.eastWest);
      }
      for (let at = run.start + .5; at < run.end; at++) {
        runBlock(steel, run, at, 0, .29, .077, .57, .140);
        runBlock(antique, run, at, side * .065, .398, .10, .058, .01);
        if (Math.round(at - run.start - .5) % 2 === 0) {
          runBlock(iron, run, at + .32, side * .062, .345, .32, .096, .015);
          runBlock(amber, run, at + .32, side * .067, .345, .255, .036, .006);
        }
      }
    }
  }

  const perimeter = [
    { eastWest: true, axis: FRAME_OFFSET, start: .42, end: map.width - .42 },
    { eastWest: true, axis: map.height - FRAME_OFFSET, start: .42, end: map.width - .42 },
    { eastWest: false, axis: FRAME_OFFSET, start: 1.25, end: map.height - 1.25 },
    { eastWest: false, axis: map.width - FRAME_OFFSET, start: 1.25, end: map.height - 1.25 },
  ];
  for (const [side, run] of perimeter.entries()) {
    const span = run.end - run.start;
    const center = run.start + span / 2;
    const inside = side % 2 === 0 ? 1 : -1;
    runBlock(iron, run, center, 0, .105, span, .21, .137);
    runBlock(steel, run, center, 0, .207, span, .042, .14);
    runBlock(antique, run, center, inside * .066, .190, span - .02, .017, .008);
    for (let i = 0; i * 2.25 + 1 < span - .8; i++) {
      const at = run.start + i * 2.25 + 1;
      runBlock(steel, run, at, 0, .114, .26, .228, .139);
      runBlock(antique, run, at, 0, .217, .27, .012, .14);
      const indicator = side === 0 && at > 14 && at < 22 ? blue : i % 3 === 0 ? signal : amber;
      runBlock(indicator, run, at, inside * .061, .133, .122, .078, .016);
      const width = Math.min(1.5, run.end - at - .38);
      if (width < .18) continue;
      const along = at + width / 2 + .21;
      for (const y of [.048,.100]) {
        pipe(y < .08 ? copper : steel, run.eastWest ? along : run.axis + inside * .109, y,
          run.eastWest ? run.axis + inside * .109 : along, .059, width, run.eastWest);
      }
    }
  }

  // Floor engraving is flush. Its pattern indicates service lanes without
  // creating collision, a highlight overlay, or a new entrance.
  const decalMaterials = new Map();
  const flush = (m, x, z, w, d, yaw = 0, layer = 1) => {
    const key = `${m.id}:${layer}`;
    if (!decalMaterials.has(key)) {
      const decal = m.clone();
      decal.polygonOffset = true;
      // Constant depth bias orders coplanar engraving without pulling it
      // through the raised gameplay light overlay at a shallow view angle.
      decal.polygonOffsetFactor = 0;
      decal.polygonOffsetUnits = -4 * layer;
      shade(decal);
      decalMaterials.set(key,decal);
      resources.materials.add(decal);
    }
    shapes(deckMarks,decalMaterials.get(key),{ at:[x,0,z], size:[w,d,1], yaw });
  };
  const approach = new Set(Object.values(map.doors).flatMap(groups => Object.values(groups).flat())
    .map(([, , x, z]) => `${x},${z}`));
  const withinRoom = (x,z) => Object.values(map.rooms)
    .some(([cx,cz,w,h]) => x >= cx && x < cx + w && z >= cz && z < cz + h);
  function grate(x, z, longSide = 1.42) {
    flush(antique, x, z, longSide, .38);
    flush(iron,x,z,longSide-.051,.33,0,2);
    for (let delta = -longSide / 2 + .079; delta < longSide / 2 - .06; delta += .085) {
      flush(steel,x+delta,z,.034,.306,0,3);
    }
    for (const side of [-1,1]) flush(iron, x + side * (longSide / 2 + .105), z, .12, .24);
  }
  for (const [room, [x,z,w,h]] of Object.entries(map.rooms)) {
    if (room === 'casino') continue;
    for (const row of [z - 1, z + h]) {
      if (row < 2 || row >= map.height) continue;
      const clear = [x, x + 1, x + w - 2, x + w - 1].filter(col =>
        !withinRoom(col,row) && !approach.has(`${col},${row}`));
      for (const col of clear.filter(col => clear.includes(col + 1))) {
        const u = col;
        const v = row - .5;
        grate(u, v, 1.25);
        flush(antique, u, v + .27, 1.32, .035);
      }
    }
  }
  for (const x of [3.2,7.7,11.6,23.4,27.4,31.9]) {
    for (const z of [.66,map.height-.66]) {
      grate(x, z, .94);
      for (let stripe = 0; stripe < 5; stripe++) flush(paint, x - .29 + stripe * .131, z + (z < 1 ? .22 : -.22), .085, .12, -.42);
    }
  }
  for (const z of [8.55,11.45,21.55,24.45]) {
    grate(4.5, z, .68);
    grate(map.width - 3.5, z, .68);
  }

  const pose = new Object3D();
  const plane = new PlaneGeometry(1,1);
  resources.geometries.add(plane);
  for (const [store, geometry] of [[boxes,box], [tubes,tube], [deckMarks,plane]]) {
    for (const [material, shapes] of store) {
      const batch = new InstancedMesh(geometry, material, shapes.length);
      for (const [index, shape] of shapes.entries()) {
        pose.position.set(...shape.at);
        pose.scale.set(...shape.size);
        pose.rotation.set(store === tubes ? Math.PI / 2 : store === deckMarks ? -Math.PI / 2 : 0, shape.yaw, 0, 'YXZ');
        pose.updateMatrix();
        batch.setMatrixAt(index, pose.matrix);
      }
      batch.computeBoundingSphere();
      scene.add(batch);
    }
  }

  const sign = document.createElement('canvas');
  sign.width = 512;
  sign.height = 128;
  const context = sign.getContext('2d');
  context.strokeStyle = '#aa7e52';
  context.lineWidth = 4;
  context.strokeRect(3,3,506,122);
  context.fillStyle = '#16110b';
  context.fillRect(8,8,496,112);
  context.fillStyle = '#dcb283';
  context.font = 'bold 48px Georgia';
  context.textAlign = 'center';
  context.fillText('♠  FULL TILT HQ', 256, 79);
  const lettering = new CanvasTexture(sign);
  lettering.colorSpace = SRGBColorSpace;
  const signGeometry = new PlaneGeometry(4.9,.47);
  const signMaterial = new MeshBasicMaterial({ map: lettering, polygonOffset:true, polygonOffsetFactor:0, polygonOffsetUnits:-8 });
  shade(signMaterial);
  const plaque = new Mesh(signGeometry, signMaterial);
  plaque.rotation.x = -Math.PI / 2;
  plaque.position.set(map.width / 2,0,map.height - .47);
  scene.add(plaque);
  resources.geometries.add(signGeometry);
  resources.materials.add(signMaterial);
  resources.textures.add(lettering);
}

export function staticPracticalField(map) {
  const sheet = document.createElement('canvas');
  const pixels = 16;
  sheet.width = map.width * pixels;
  sheet.height = map.height * pixels;
  const ctx = sheet.getContext('2d');
  ctx.scale(pixels,pixels);
  ctx.globalCompositeOperation = 'lighter';
  function pool(x,z,r,color,level) {
    const ramp = ctx.createRadialGradient(x,z,.07,x,z,r);
    ramp.addColorStop(0,`rgba(${color},${level})`);
    ramp.addColorStop(.33,`rgba(${color},${level * .56})`);
    ramp.addColorStop(1,`rgba(${color},0)`);
    ctx.fillStyle = ramp;
    ctx.fillRect(x-r,z-r,r*2,r*2);
  }
  const amber = '255,139,55';
  const red = '255,58,42';
  const blue = '49,148,255';
  const rose = '209,27,150';
  for (const [i,x] of [3,7,11,15.2,19.2,21,26,30,33].entries()) {
    pool(x,1.22,i>=3 && i<=5 ? 1.45 : 1.05, i>=3 && i<=5 ? blue : i%3===0 ? red : amber,.69);
    pool(x,map.height-1.27,1.13,i%3===1 ? red : amber,.64);
  }
  for (const z of [8.5,11.6,21.6,24.6]) {
    pool(4.5,z,1.01,amber,.65);
    pool(map.width-3.5,z,1.01,amber,.65);
  }
  const roomPools = [
    ['after',-1,0,rose,.70], ['control',1,1,blue,.64],
    ['workshop',1,0,red,.59], ['back',-1,1,red,.53],
  ];
  for (const [id,x,z,color,intensity] of roomPools) {
    if (!map.rooms[id]) continue;
    const [col,row,w,d] = map.rooms[id];
    pool(col-1+w/2+x*(w/2+.35),row-1+d/2+z*(d/2-.2),1.65,color,intensity);
  }
  for (const [, , x, z] of Object.values(map.doors.casino ?? {}).flat()) pool(x-.5,z-.5,1.02,amber,.58);
  return new CanvasTexture(sheet);
}
