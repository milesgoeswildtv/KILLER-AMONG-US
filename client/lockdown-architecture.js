import { BoxGeometry, InstancedMesh, MeshStandardMaterial, Object3D, SRGBColorSpace } from 'three';
import { boundaryEdges } from '../public/board-architecture.js';

export async function addLockdownArchitecture(scene, map, assets, shade, loader) {
  const underground = map.layout === 'underbelly';
  const surface = await loader.loadAsync(underground ? '/tabletop/stone.webp' : '/tabletop/marble.webp');
  surface.colorSpace = SRGBColorSpace;
  assets.textures.add(surface);
  const material = options => {
    const result = new MeshStandardMaterial(options);
    assets.materials.add(result);
    shade(result);
    return result;
  };
  const deck = material({ map: surface, color: underground ? 0x6a6861 : 0x615952, roughness: underground ? .85 : .52, metalness: .08 });
  const casing = material({ map: surface, color: underground ? 0x484747 : 0x2c2725, roughness: .82 });
  const trim = material({ color: underground ? 0x494d50 : 0x856246, metalness: .55, roughness: .52 });
  const infill = material({ map: surface, color: underground ? 0x252526 : 0x333032, roughness: .95 });
  const runner = material({ color: 0x431920, roughness: .89 });
  const piping = material({ color: underground ? 0x53483c : 0x5c3527, metalness: .58, roughness: .60 });
  const fixture = material({ color: 0xb8764b, emissive: 0xb86330, emissiveIntensity: .63 });
  const cube = new BoxGeometry(1, 1, 1);
  assets.geometries.add(cube);
  const pose = new Object3D();
  const populate = (name, material, rectangles) => {
    if (!rectangles.length) return;
    const batch = new InstancedMesh(cube, material, rectangles.length);
    batch.name = name;
    rectangles.forEach(([x,y,z,w,h,d], i) => {
      pose.position.set(x,y,z);
      pose.scale.set(w,h,d);
      pose.updateMatrix();
      batch.setMatrixAt(i, pose.matrix);
    });
    batch.computeBoundingSphere();
    scene.add(batch);
  };
  const tiles = map.walkable.map(tile => tile.split(',').map(Number)).filter(([x,z]) =>
    !Object.values(map.rooms).some(([col,row,w,h]) => x >= col && x < col + w && z >= row && z < row + h));
  populate('Modular circulation floor', deck, tiles.map(([x,z]) => [x-.5,-.091,z-.5,.997,.18,.997]));
  const occupied = new Set(map.walkable);
  const solid = [];
  for (let z = 2; z < map.height; z++) for (let x = 2; x < map.width; x++) {
    if (!occupied.has(`${x},${z}`)) solid.push([x - .5, -.28, z - .5, 1.001, .12, 1.001]);
  }
  populate('Foundation and bedrock', infill, solid);
  if (map.rooms.casino) {
    const [cx,cz,w] = map.rooms.casino;
    const longitudinal = tiles.filter(([x,z]) => x === cx + Math.floor(w / 2) && z >= 12 && z <= 33);
    const transverse = tiles.filter(([x,z]) => z === cz + 2 && x > 12 && x < 39 && x !== cx + Math.floor(w / 2));
    populate('Casino approach runners', runner, [
      ...longitudinal.map(([x,z]) => [x-.5,.001,z-.5,.77,.004,1]),
      ...transverse.map(([x,z]) => [x-.5,.001,z-.5,1,.004,.77]),
    ]);
    populate('Brass runner inlay', trim, [
      ...longitudinal.flatMap(([x,z]) => [-.36,.36].map(d => [x-.5+d,.005,z-.5,.011,.003,1])),
      ...transverse.flatMap(([x,z]) => [-.36,.36].map(d => [x-.5,.005,z-.5+d,1,.003,.011])),
    ]);
  }
  const walls = boundaryEdges(map);
  const height = underground ? 1.38 : .64;
  const molding = (edge, y, h, thick) => [edge.x+edge.w/2, y, edge.y+edge.h/2,
    edge.nx ? thick : edge.w, h, edge.nx ? edge.h : thick];
  populate('Circulation walls', casing, walls.map(edge => molding(edge, height / 2, height, .135)));
  populate('Wall caps and conduit trays', trim, walls.flatMap(edge => [
    molding(edge, height, .041, .17),
    molding(edge, .077, .10, .174),
  ]));
  populate('Service conduits', piping, walls.flatMap(edge => [
    molding(edge, height * .60, .032, .16),
    molding(edge, height * .68, .026, .17),
  ]));
  populate('Industrial fixtures', fixture, walls.flatMap(edge => {
    const length = edge.nx ? edge.h : edge.w;
    return Array.from({ length: Math.floor(length / 4) }, (_, i) => {
      const offset = 2 + i * 4;
      return [edge.x + (edge.nx ? edge.w / 2 - edge.nx * .075 : offset), height * .77,
        edge.y + (edge.nx ? offset : edge.h / 2 - edge.ny * .075), edge.nx ? .10 : .26, .065, edge.nx ? .26 : .10];
    });
  }));
}
