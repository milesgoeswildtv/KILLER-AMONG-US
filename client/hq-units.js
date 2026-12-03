import {
  BoxGeometry, BufferAttribute, CanvasTexture, Color, CylinderGeometry, Group, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PlaneGeometry, SphereGeometry, SRGBColorSpace, Texture,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Review silhouettes use the established suspect identities. They carry no
// role, health, equipment, or other private gameplay metadata.
const suits = {
  '3EYS': [0x302522, 0xd1aa8a, 0x32211b, 'long', 1.02, 0xe0d3ba],
  aNDu: [0x304346, 0xc98965, 0x141514, 'short', 1.01, 0x584f49],
  Greatlegs: [0x682839, 0xe4a483, 0x261a19, 'long', 1.01, 0x71303e],
  Highsmokezz: [0x26292b, 0xc88968, 0x231d19, 'cap', 1.06, 0x987341],
  'John Wick': [0x443733, 0xbd8267, 0x19131a, 'short', .99, 0x736c52],
  Kass: [0x3f2529, 0xd89675, 0x39231e, 'long', .98, 0xba9d71],
  Leda: [0x3c3943, 0xe1a994, 0x1b191c, 'long', .96, 0x612539],
  'Noah Buddy': [0x273739, 0x845d50, 0x242a2a, 'hood', 1.04, 0x776253],
  Sam: [0x292326, 0xc4866d, 0x331d1b, 'cap', 1.07, 0x8e3841],
  Squeaky: [0x3d2c3b, 0xa25c45, 0x1e181a, 'long', .97, 0xb24c76],
  Taytrash: [0x45403a, 0xc5846d, 0x2b1e1c, 'short', 1.08, 0x6f4634],
  Wescoastin: [0x263b45, 0xe5ae87, 0x211e20, 'short', 1.02, 0xd5c2ad],
};
const fallback = [0x323c40, 0xb38570, 0x292628, 'short', 1, 0x504037];

function silhouette(character) {
  const [coat, skin, hair, style, height, shirt] = suits[character] ?? fallback;
  const parts = [];
  const apply = (primitive, color, x, y, z, sx, sy, sz, tilt = 0) => {
    const geometry = primitive.index ? primitive.toNonIndexed() : primitive;
    if (primitive !== geometry) primitive.dispose();
    geometry.scale(sx, sy, sz);
    geometry.rotateZ(tilt);
    geometry.translate(x, y, z);
    geometry.deleteAttribute('uv');
    const tint = new Color(color);
    const values = Array(geometry.attributes.position.count).fill(0).flatMap(() => [tint.r,tint.g,tint.b]);
    geometry.setAttribute('color', new BufferAttribute(Float32Array.from(values), 3));
    parts.push(geometry);
  };
  const sphere = (...args) => apply(new SphereGeometry(1, 10, 6), ...args);
  const taper = (top, bottom, ...args) => apply(new CylinderGeometry(top,bottom,1,8), ...args);
  const box = (...args) => apply(new BoxGeometry(1,1,1), ...args);
  const tailored = style === 'long';
  const shoulder = tailored ? .154 : .172;
  // Tailored coat, flat-front shirt, layered lapels and belt.
  taper(.92,1.06,coat,0,.521,0,.145,.34,.111);
  sphere(coat,0,.681,-.003,shoulder,.111,.113);
  taper(.93,1.18,coat,0,.385,-.002,.142,.163,.106);
  sphere(shirt,0,.572,.086,.052,.184,.022);
  box(0x211816,0,.465,.106,.237,.029,.029);
  box(0x9f7441,.014,.466,.119,.039,.030,.009);
  for (const side of [-1,1]) {
    const x = side * .077;
    taper(.9,1.07,0x27232a,x,.230,-.009,.052,.36,.065,side * .036);
    sphere(0x201717,x,.043,.025,.062,.049,.095);
    sphere(coat,side * .159,.595,-.007,.056,.118,.055,side * .20);
    taper(.88,1.06,coat,side * .195,.467,.009,.046,.23,.043,side * .12);
    sphere(skin,side * .209,.343,.019,.030,.045,.028);
    box(0x8a6950,side * .061,.632,.104,.016,.113,.014,-side * .37);
  }
  sphere(skin,0,.742,.003,.044,.087,.045);
  sphere(skin,0,.843,.015,.080,.101,.071);
  sphere(skin,0,.836,.079,.022,.028,.024);
  sphere(hair,0,.889,-.005,.084,.059,.073);
  for (const side of [-1,1]) {
    sphere(hair,side*.058,.865,-.022,.033,.055,.063);
    box(0x1a141b,side*.028,.853,.077,.024,.010,.010);
  }
  if (style === 'long') {
    sphere(hair,0,.779,-.058,.111,.132,.055);
    for (const side of [-1,1]) sphere(hair,side*.073,.785,.017,.035,.104,.030,side * .14);
  } else if (style === 'cap') {
    sphere(coat,0,.911,-.008,.098,.040,.087);
    sphere(coat,0,.877,.078,.092,.012,.063);
    box(shirt,0,.912,.057,.055,.027,.015);
  } else if (style === 'hood') {
    sphere(coat,0,.834,-.073,.118,.123,.057);
    for (const side of [-1,1]) sphere(coat,side*.079,.851,-.021,.042,.095,.081);
    box(coat,0,.808,.080,.120,.064,.016);
  }
  if (['Kass', 'aNDu', 'Sam', 'John Wick','Wescoastin'].includes(character)) {
    for (const side of [-1,1]) box(0x221917,side*.037,.856,.084,.051,.027,.014);
    box(0x987855,0,.862,.093,.024,.009,.008);
  }
  const combined = mergeGeometries(parts);
  for (const geometry of parts) geometry.dispose();
  combined.scale(height, height, height);
  return combined;
}

export function buildUnits(scene, resources, shade) {
  const units = new Map();
  const meshes = new Map();
  const pieceMaterials = new Map();
  const skin = new MeshStandardMaterial({ vertexColors: true, roughness: .73 });
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(32,32,5,32,32,30);
  gradient.addColorStop(0,'#060403cc');
  gradient.addColorStop(1,'#06040300');
  context.fillStyle = gradient;
  context.fillRect(0,0,64,64);
  const shadowTexture = new CanvasTexture(canvas);
  const contact = new MeshBasicMaterial({ map: shadowTexture, transparent: true, depthWrite: false });
  const shadowPlane = new PlaneGeometry(.71,.60);
  const piecePlane = new PlaneGeometry(1, 1).translate(0, .5, 0);
  const base = new CylinderGeometry(.230,.257,.050,20);
  const ownBase = new MeshStandardMaterial({ color: 0xa87639, metalness: .50, roughness: .44, emissive: 0x281506 });
  const otherBase = new MeshStandardMaterial({ color: 0x695341, metalness: .45, roughness: .53 });
  for (const material of [skin, contact, ownBase, otherBase]) {
    shade(material);
    resources.materials.add(material);
  }
  resources.geometries.add(shadowPlane);
  resources.geometries.add(piecePlane);
  resources.geometries.add(base);
  resources.textures.add(shadowTexture);

  function pieceMaterial(image) {
    if (!pieceMaterials.has(image.src)) {
      const texture = new Texture(image);
      texture.colorSpace = SRGBColorSpace;
      texture.needsUpdate = true;
      const material = new MeshBasicMaterial({ map: texture, alphaTest: .2, toneMapped: false });
      shade(material);
      resources.textures.add(texture);
      resources.materials.add(material);
      pieceMaterials.set(image.src, material);
    }
    return pieceMaterials.get(image.src);
  }

  function update(visible, cameraYaw) {
    const current = new Set(visible.map(unit => unit.id));
    for (const [id, { model }] of units) if (!current.has(id)) {
      scene.remove(model);
      units.delete(id);
    }
    for (const unit of visible) {
      let entry = units.get(unit.id);
      const artwork = unit.artwork?.src;
      if (!entry || entry.artwork !== artwork || entry.character !== unit.character) {
        if (entry) scene.remove(entry.model);
        const model = new Group();
        const shadow = new Mesh(shadowPlane, contact);
        shadow.rotation.x = -Math.PI / 2;
        shadow.position.y = -.022;
        let body;
        if (unit.artwork) {
          // The original piece includes its own plinth. Keep the artwork upright
          // toward the camera as a depth-tested object at the player's tile.
          body = new Mesh(piecePlane, pieceMaterial(unit.artwork));
          body.rotation.order = 'YXZ';
          const aspect = unit.artwork.naturalWidth / unit.artwork.naturalHeight;
          const height = Math.min(.94, .98 / aspect);
          body.scale.set(height * aspect, height, 1);
        } else {
          if (!meshes.has(unit.character)) {
            const geometry = silhouette(unit.character);
            resources.geometries.add(geometry);
            meshes.set(unit.character, geometry);
          }
          body = new Mesh(meshes.get(unit.character), skin);
          model.add(new Mesh(base, unit.mine ? ownBase : otherBase));
        }
        model.add(shadow, body);
        entry = { model, body, artwork, character: unit.character };
        units.set(unit.id, entry);
        scene.add(model);
      }
      const { model, body } = entry;
      model.position.set(unit.x, .028, unit.z);
      const h = unit.heading;
      if (artwork) body.rotation.y = cameraYaw;
      else if (h) body.rotation.y = Math.atan2(h[0], h[1]);
      body.rotation.x = unit.lift ? -.10 : 0;
      body.position.y = .002 + (unit.lift ?? 0);
      if (unit.downed) {
        body.position.y = .06;
        body.rotation.x = artwork ? Math.PI / 3 : Math.PI / 2;
      }
    }
  }
  return update;
}
