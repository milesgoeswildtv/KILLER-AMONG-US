import {
  BoxGeometry, DirectionalLight, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  InstancedMesh, Object3D, OrthographicCamera, PlaneGeometry, Scene, SRGBColorSpace, TextureLoader, WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EXPANDED_MAP } from '../server/maps.js';
import { canvasTexture } from './room-scene.js';

const INK_PER_TILE = 24;
const STATIC_LAYERS = ['base-floor', 'fixed-partitions', 'below-grade-shell'];

function ordered(value) {
  if (Array.isArray(value)) return value.map(ordered);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])]));
  }
  return value;
}

export function matchesHeadquarters(map) {
  return ['width', 'height', 'rooms', 'doors', 'walls']
    .every(key => JSON.stringify(ordered(map[key])) === JSON.stringify(ordered(EXPANDED_MAP[key])));
}

// Match the existing tabletop canvas tint in display space. The bake is already
// included in the material response before the per-viewer darkness is applied.
function applyFog(material, uniforms) {
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'varying vec2 vBoardXZ;\n' + shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      `#include <worldpos_vertex>
      vec4 boardPosition = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        boardPosition = instanceMatrix * boardPosition;
      #endif
      vBoardXZ = (modelMatrix * boardPosition).xz;`,
    );
    shader.fragmentShader = `
      varying vec2 vBoardXZ;
      uniform sampler2D boardShadow;
      uniform sampler2D boardLantern;
      uniform vec2 boardDimensions;
    ` + shader.fragmentShader.replace('#include <colorspace_fragment>', `
      #include <colorspace_fragment>
      vec2 uv = vec2(vBoardXZ.x / boardDimensions.x, 1.0 - vBoardXZ.y / boardDimensions.y);
      vec4 shadow = texture2D(boardShadow, uv);
      vec4 lantern = texture2D(boardLantern, uv);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, shadow.rgb, shadow.a);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, lantern.rgb, lantern.a);
    `);
  };
}

export function headquartersParts(map, lod) {
  const root = '/tabletop/headquarters/';
  const bakeMap = id => `${root}${id}-${lod}.${lod === 'lod1' ? 'webp' : 'png'}`;
  return [
    ...STATIC_LAYERS.map(name => ({
      id: name, x: 0, z: 0, model: `${root}${name}-${lod}.glb`, bake: bakeMap(name),
    })),
    ...Object.entries(map.rooms).map(([id, [col, row]]) => {
      const file = id === 'office' ? '/tabletop/back-office/room' :
        id === 'vault' && lod === 'lod0' ? '/tabletop/vault/room' : `${root}${id}-${lod}`;
      return {
        id, x: col - 1, z: row - 1, model: file + '.glb',
        bake: lod === 'lod0' && file.endsWith('/room') ? `${file.slice(0, -4)}irradiance.png` : bakeMap(id),
      };
    }),
  ];
}

export async function loadHeadquarters(map, doors, lighting, onContextLost, signal, lod,
  parts = headquartersParts(map, lod)) {
  if (signal.aborted || !matchesHeadquarters(map)) return null;
  const canvas = document.createElement('canvas');
  if (!canvas.getContext('webgl2', { alpha: true, antialias: true })) return null;
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0);
  const scene = new Scene();
  const camera = new OrthographicCamera();
  const assets = { geometries: new Set(), materials: new Set(), textures: new Set() };

  function releaseAssets() {
    for (const resource of assets.geometries) resource.dispose();
    for (const resource of assets.materials) resource.dispose();
    for (const texture of assets.textures) {
      texture.dispose();
      texture.image?.close?.();
    }
    for (const set of Object.values(assets)) set.clear();
  }
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    signal.removeEventListener('abort', dispose);
    canvas.removeEventListener('webglcontextlost', lost);
    releaseAssets();
    renderer.dispose();
    if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
  }
  function lost() {
    dispose();
    onContextLost();
  }
  canvas.addEventListener('webglcontextlost', lost, { once: true });
  signal.addEventListener('abort', dispose, { once: true });

  try {
    const fog = {
      boardShadow: { value: canvasTexture(lighting.dark.texture, false) },
      boardLantern: { value: canvasTexture(lighting.warm.texture, false) },
      boardDimensions: { value: [map.width, map.height] },
    };
    assets.textures.add(fog.boardShadow.value);
    assets.textures.add(fog.boardLantern.value);
    const loader = new GLTFLoader();
    const textureLoader = new TextureLoader();
    const loaded = await Promise.allSettled(parts.map(async part => {
      const [model, irradiance] = await Promise.allSettled([
        loader.loadAsync(part.model), textureLoader.loadAsync(part.bake),
      ]);
      if (irradiance.status === 'fulfilled') {
        const bake = irradiance.value;
        assets.textures.add(bake);
        bake.colorSpace = SRGBColorSpace;
        bake.channel = 1;
        bake.flipY = false;
        bake.needsUpdate = true;
      }
      if (model.status === 'fulfilled') {
        const root = model.value.scene;
        root.name = part.id;
        root.position.set(part.x, 0, part.z);
        scene.add(root);
        root.traverse(node => {
          if (!node.isMesh) return;
          assets.geometries.add(node.geometry);
          const material = node.material;
          assets.materials.add(material);
          for (const value of Object.values(material)) if (value?.isTexture) assets.textures.add(value);
          if (irradiance.status === 'fulfilled') {
            material.lightMap = irradiance.value;
            material.lightMapIntensity = 0.66;
          }
          applyFog(material, fog);
        });
      }
      if (model.status === 'rejected') throw model.reason;
      if (irradiance.status === 'rejected') throw irradiance.reason;
    }));
    if (disposed) {
      releaseAssets();
      return null;
    }
    const failure = loaded.find(item => item.status === 'rejected');
    if (failure) throw failure.reason;

    scene.add(new HemisphereLight(0xffeee0, 0x65566a, 1.15));
    const key = new DirectionalLight(0xffddba, 1.6);
    key.position.set(3, 8, 5);
    scene.add(key);
    const fill = new DirectionalLight(0xc3d2fa, 0.45);
    fill.position.set(-4, 6, -3);
    scene.add(fill);

    function mesh(geometry, material, x, y, z) {
      assets.geometries.add(geometry);
      assets.materials.add(material);
      const node = new Mesh(geometry, material);
      node.position.set(x, y, z);
      scene.add(node);
      return node;
    }
    const gate = new MeshStandardMaterial({ color: 0x432b25, roughness: 0.67, metalness: 0.29 });
    const brass = new MeshStandardMaterial({
      color: 0xa87946, emissive: 0x472810, roughness: 0.51, metalness: 0.35,
    });
    applyFog(gate, fog);
    applyFog(brass, fog);
    const thresholdGeometry = new BoxGeometry(1, 1, 1);
    assets.geometries.add(thresholdGeometry);
    const barriers = new InstancedMesh(thresholdGeometry, gate, doors.length);
    const sills = new InstancedMesh(thresholdGeometry, brass, doors.length);
    assets.materials.add(gate);
    assets.materials.add(brass);
    barriers.frustumCulled = false;
    sills.frustumCulled = false;
    scene.add(barriers, sills);
    const thresholdPose = new Object3D();
    function updateThresholds(routing) {
      barriers.count = 0;
      sills.count = 0;
      for (const edge of doors) {
        const open = edge.side === 'both' || edge.side === routing;
        const batch = open ? sills : barriers;
        thresholdPose.position.set(edge.x + edge.w / 2, open ? 0.004 : 0.255, edge.y + edge.h / 2);
        if (open) thresholdPose.scale.set(edge.nx ? 0.09 : 0.84, 0.008, edge.nx ? 0.84 : 0.09);
        else thresholdPose.scale.set(edge.w, 0.51, edge.h);
        thresholdPose.updateMatrix();
        batch.setMatrixAt(batch.count++, thresholdPose.matrix);
      }
      barriers.instanceMatrix.needsUpdate = true;
      sills.instanceMatrix.needsUpdate = true;
    }

    // Legal routes and the active Flood Light tiles are already projected by
    // BoardScene from the server view. The GLB never encodes either overlay.
    const overlay = document.createElement('canvas');
    overlay.width = map.width * INK_PER_TILE;
    overlay.height = map.height * INK_PER_TILE;
    const ink = overlay.getContext('2d');
    const marks = canvasTexture(overlay);
    assets.textures.add(marks);
    const floor = mesh(new PlaneGeometry(map.width, map.height),
      new MeshBasicMaterial({ map: marks, transparent: true, depthWrite: false, toneMapped: false }),
      map.width / 2, 0.012, map.height / 2);
    floor.rotation.x = -Math.PI / 2;

    let previousLight, previousMarks, previousRouting;
    return {
      dispose,
      lod,
      draw(target, projection, [w, h, pixelsX, pixelsY], routing, lightStamp, highlightKey, drawHighlights) {
        if (disposed || !pixelsX || !pixelsY) return;
        if (lightStamp !== previousLight) {
          fog.boardShadow.value.needsUpdate = true;
          fog.boardLantern.value.needsUpdate = true;
          previousLight = lightStamp;
        }
        if (highlightKey !== previousMarks) {
          ink.setTransform(1, 0, 0, 1, 0, 0);
          ink.clearRect(0, 0, overlay.width, overlay.height);
          ink.setTransform(INK_PER_TILE, 0, 0, INK_PER_TILE, 0, 0);
          drawHighlights(ink);
          marks.needsUpdate = true;
          previousMarks = highlightKey;
        }
        if (routing !== previousRouting) {
          updateThresholds(routing);
          previousRouting = routing;
        }
        const [focusX, focusZ] = projection.ground(w / 2, h / 2);
        const tilt = Math.hypot(projection.matrix[1], projection.matrix[3]) / projection.scale;
        const distance = 50 * Math.sqrt(1 - tilt * tilt);
        camera.position.set(focusX + distance * projection.sin, 50 * tilt, focusZ + distance * projection.cos);
        camera.lookAt(focusX, 0, focusZ);
        camera.left = -w / (2 * projection.scale);
        camera.right = -camera.left;
        camera.top = h / (2 * projection.scale);
        camera.bottom = -camera.top;
        camera.far = 150;
        camera.updateProjectionMatrix();
        if (canvas.width !== pixelsX || canvas.height !== pixelsY) renderer.setSize(pixelsX, pixelsY, false);
        renderer.render(scene, camera);
        target.setTransform(1, 0, 0, 1, 0, 0);
        target.clearRect(0, 0, pixelsX, pixelsY);
        target.drawImage(canvas, 0, 0);
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
