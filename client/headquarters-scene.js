import {
  AgXToneMapping, BoxGeometry, DirectionalLight, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PMREMGenerator, Vector3, Vector4,
  InstancedMesh, Object3D, OrthographicCamera, PlaneGeometry, Scene, SRGBColorSpace, TextureLoader, WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { addCirculationArchitecture, staticPracticalField } from './circulation.js';
import { buildUnits } from './hq-units.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { addLockdownArchitecture } from './lockdown-architecture.js';
import { edgeOpen, gateHeight } from '../public/board-architecture.js';
import { EXPANDED_MAP } from '../server/maps.js';
import { canvasTexture } from './room-scene.js';

const INK_PER_TILE = 24;
const STATIC_LAYERS = ['base-floor', 'below-grade-shell'];

function ordered(value) {
  if (Array.isArray(value)) return value.map(ordered);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])]));
  }
  return value;
}

export function matchesHeadquarters(map) {
  if (['lockdown-hq', 'underbelly'].includes(map.layout)) return Array.isArray(map.walkable);
  return ['width', 'height', 'rooms', 'doors', 'walls']
    .every(key => JSON.stringify(ordered(map[key])) === JSON.stringify(ordered(EXPANDED_MAP[key])));
}

// Light sources blend into the materials before tone mapping. The darkness
// field is applied to the resulting colors so exposure cannot lift the shadows.
// Player disclosure still comes exclusively from the server snapshot.
function shadeEnvironment(material, uniforms, cutaway = true) {
  material.customProgramCacheKey = () => cutaway ? 'hq-environment' : 'hq-unit';
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'varying vec3 vHQWorld;\n' + shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      `#include <worldpos_vertex>
      vec4 hqPosition = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        hqPosition = instanceMatrix * hqPosition;
      #endif
      vHQWorld = (modelMatrix * hqPosition).xyz;`,
    );
    shader.fragmentShader = `
      varying vec3 vHQWorld;
      uniform sampler2D boardShadow;
      uniform sampler2D boardLantern;
      uniform sampler2D staticPractical;
      uniform vec2 boardDimensions;
      uniform vec3 cutSubject;
      uniform vec3 cutRay;
      uniform vec3 cutRight;
      uniform float cutEnabled;
      uniform vec4 effectLight[3];
      uniform float effectIntensity[3];
    ` + shader.fragmentShader.replace('#include <tonemapping_fragment>', `
      vec2 hqUV = vec2(vHQWorld.x / boardDimensions.x, 1.0 - vHQWorld.z / boardDimensions.y);
      vec4 shadow = texture2D(boardShadow, hqUV);
      float glow = texture2D(boardLantern, hqUV).a;
      gl_FragColor.rgb += vec3(0.20, 0.090, 0.030) * glow;
      vec4 practical = texture2D(staticPractical, hqUV);
      vec3 hue = pow(max(practical.rgb, vec3(0.0)), vec3(2.2));
      gl_FragColor.rgb += hue * practical.a * (0.105 + 0.08 * gl_FragColor.rgb);
      ${cutaway ? `
      if (cutEnabled > 0.5 && vHQWorld.y > 0.045) {
        vec3 difference = vHQWorld - cutSubject;
        float depth = dot(difference, cutRay);
        vec3 cutUp = cross(cutRay, cutRight);
        vec2 offset = vec2(dot(difference, cutRight), dot(difference, cutUp));
        float distanceToPawn = length(offset / vec2(0.79, 0.83));
        float fade = (1.0 - smoothstep(0.55, 1.0, distanceToPawn)) *
          smoothstep(0.03, 0.32, depth) * (1.0 - smoothstep(3.25, 4.45, depth));
        float noise = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
        if (fade * 0.97 > noise) discard;
      }` : ''}
      #include <tonemapping_fragment>
    `).replace('#include <colorspace_fragment>', `
      #include <colorspace_fragment>
      // Allow a small, localized lift at the core of an architectural light.
      float practicalLift = .18 * smoothstep(.25, .82, practical.a);
      float eventLift = 0.0;
      for (int i = 0; i < 3; ++i) {
        if (effectIntensity[i] <= 0.0) continue;
        float reach = max(.10, effectLight[i].w);
        float local = 1.0 - smoothstep(.12, reach, distance(vHQWorld, effectLight[i].xyz));
        eventLift = max(eventLift, local * local * effectIntensity[i]);
      }
      gl_FragColor.rgb = mix(gl_FragColor.rgb, shadow.rgb, shadow.a * (1.0 - max(practicalLift, eventLift)));
    `);
  };
}

export function headquartersParts(map, lod) {
  const root = '/tabletop/headquarters/';
  const bakeMap = id => `${root}${id}-${lod}.${lod === 'lod1' ? 'webp' : 'png'}`;
  return [
    ...(map.layout ? [] : STATIC_LAYERS).map(name => ({
      id: name, x: 0, z: 0, model: `${root}${name}-${lod}.glb`, bake: bakeMap(name),
    })),
    ...Object.entries(map.rooms).map(([id, [col, row]]) => {
      const file = `/tabletop/environment/${id}`;
      return { id, x: col - 1, z: row - 1, model: file + '.glb', bake: file + '-irradiance.webp' };
    }),
  ];
}

export async function loadHeadquarters(map, doors, lighting, onContextLost, signal, lod) {
  const parts = headquartersParts(map, lod);
  if (signal.aborted || !matchesHeadquarters(map)) return null;
  const canvas = document.createElement('canvas');
  if (!canvas.getContext('webgl2', { alpha: true, antialias: true })) return null;
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = AgXToneMapping;
  renderer.toneMappingExposure = 1.09;
  const scene = new Scene();
  const camera = new OrthographicCamera();
  let reflectionTarget;
  let presentation;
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
    presentation?.dispose();
    releaseAssets();
    reflectionTarget?.dispose();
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
    const practical = staticPracticalField(map);
    assets.textures.add(practical);
    const fog = {
      staticPractical: { value: practical },
      boardShadow: { value: canvasTexture(lighting.dark.texture, false) },
      boardLantern: { value: canvasTexture(lighting.warm.texture, false) },
      boardDimensions: { value: [map.width, map.height] },
      cutSubject: { value: new Vector3() },
      cutRay: { value: new Vector3() },
      cutRight: { value: new Vector3() },
      cutEnabled: { value: 0 },
      effectLight: { value: Array.from({ length: 3 }, () => new Vector4()) },
      effectIntensity: { value: [0, 0, 0] },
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
        bake.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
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
          for (const material of [].concat(node.material)) {
            assets.materials.add(material);
            for (const value of Object.values(material)) if (value?.isTexture) {
              value.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
              assets.textures.add(value);
            }
            if (irradiance.status === 'fulfilled') {
              material.lightMap = irradiance.value;
              material.lightMapIntensity = part.model.includes('/environment/') ? .96 : .78;
            }
            shadeEnvironment(material, fog);
          }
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

    const reflection = new RoomEnvironment();
    const probe = new PMREMGenerator(renderer);
    reflectionTarget = probe.fromScene(reflection, .045);
    scene.environment = reflectionTarget.texture;
    scene.environmentIntensity = .40;
    reflection.dispose();
    probe.dispose();
    if (map.layout) await addLockdownArchitecture(scene, map, assets, material => shadeEnvironment(material, fog), textureLoader);
    else addCirculationArchitecture(scene, map, assets, material => shadeEnvironment(material, fog));
    if (disposed) {
      releaseAssets();
      return null;
    }
    const updateUnits = buildUnits(scene, assets, material => shadeEnvironment(material, fog, false));
    scene.add(new HemisphereLight(0xffe3c9, 0x5a5053, .52));
    const key = new DirectionalLight(0xffddb5, 1.14);
    key.position.set(3, 8, 5);
    scene.add(key);
    const fill = new DirectionalLight(0xc3d2fa, 0.28);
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
    shadeEnvironment(gate, fog);
    shadeEnvironment(brass, fog);
    const thresholdGeometry = new BoxGeometry(1, 1, 1);
    assets.geometries.add(thresholdGeometry);
    const capacity = doors.length + (map.layout === 'underbelly' ? 8 : 0);
    const barriers = new InstancedMesh(thresholdGeometry, gate, capacity);
    const sills = new InstancedMesh(thresholdGeometry, brass, capacity);
    assets.materials.add(gate);
    assets.materials.add(brass);
    barriers.frustumCulled = false;
    sills.frustumCulled = false;
    scene.add(barriers, sills);
    const accessHardware = map.layout ? new InstancedMesh(thresholdGeometry, brass, 64) : null;
    if (accessHardware) {
      accessHardware.count = 0;
      accessHardware.frustumCulled = false;
      scene.add(accessHardware);
    }
    const thresholdPose = new Object3D();
    function updateThresholds(routing, frame) {
      barriers.count = 0;
      sills.count = 0;
      for (const edge of doors) {
        const open = edgeOpen(edge, routing, frame?.doorStates);
        const batch = open ? sills : barriers;
        thresholdPose.position.set(edge.x + edge.w / 2, open ? 0.004 : 0.255, edge.y + edge.h / 2);
        if (open) thresholdPose.scale.set(edge.nx ? 0.09 : 0.84, 0.008, edge.nx ? 0.84 : 0.09);
        else thresholdPose.scale.set(edge.w, 0.51, edge.h);
        thresholdPose.updateMatrix();
        batch.setMatrixAt(batch.count++, thresholdPose.matrix);
      }
      for (const edge of frame?.gateEdges ?? []) {
        const opened = edge.state === 'open';
        if (opened) continue;
        const height = gateHeight(edge, frame.serverTime);
        if (height < .01) continue;
        thresholdPose.position.set(edge.x + edge.w / 2, height / 2, edge.y + edge.h / 2);
        thresholdPose.scale.set(edge.w, height, edge.h);
        thresholdPose.updateMatrix();
        barriers.setMatrixAt(barriers.count++, thresholdPose.matrix);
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

    function updateAccess(markers) {
      accessHardware.count = 0;
      const add = (x,y,z,w,h,d) => {
        thresholdPose.position.set(x,y,z);
        thresholdPose.scale.set(w,h,d);
        thresholdPose.updateMatrix();
        accessHardware.setMatrixAt(accessHardware.count++, thresholdPose.matrix);
      };
      for (const marker of markers.slice(0, 7)) {
        const [x,z] = marker.tile.split(',').map(value => Number(value) - .5);
        if (map.layout === 'underbelly') {
          for (const side of [-.22,.22]) add(x + side,.51,z-.39,.041,1.02,.048);
          for (let i = 1; i < 6; i++) add(x,.16*i,z-.39,.45,.028,.045);
        } else {
          for (const side of [-.28,.28]) {
            add(x+side,.009,z,.035,.018,.59);
            add(x,.009,z+side,.55,.018,.035);
          }
          for (let i = -2; i <= 2; i++) add(x,.006,z+i*.082,.46,.012,.018);
        }
      }
      accessHardware.instanceMatrix.needsUpdate = true;
    }

    let previousLight, previousMarks, previousRouting, previousAccess;
    return {
      dispose,
      lod,
      canvas,
      async enablePresentation(options) {
        if (disposed) return null;
        const { createPresentation } = await import('./fx/runtime.js');
        presentation ??= await createPresentation(scene, camera, { ...options, signal,
          shade: material => shadeEnvironment(material, fog) });
        return presentation;
      },
      metrics() {
        const { calls, triangles } = renderer.info.render;
        return { calls, triangles, ...presentation?.stats };
      },
      draw(target, projection, [w, h, pixelsX, pixelsY], routing, lightStamp, highlightKey, drawHighlights, frame) {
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
          // Keep the transparent board-sized plane out of the render pass
          // when there are no route or Flood Light tiles to display.
          floor.visible = drawHighlights(ink) !== false;
          if (floor.visible) marks.needsUpdate = true;
          previousMarks = highlightKey;
        }
        const thresholdKey = frame?.groundKey ?? routing;
        if (thresholdKey !== previousRouting || frame?.gateMotion) {
          updateThresholds(routing, frame);
          previousRouting = thresholdKey;
        }
        if (accessHardware) {
          const markers = frame?.markers ?? [];
          const key = markers.map(marker => marker.tile).join(';');
          if (key !== previousAccess) {
            updateAccess(markers);
            previousAccess = key;
          }
        }
        const [focusX, focusZ] = projection.ground(w / 2, h / 2);
        const tilt = Math.hypot(projection.matrix[1], projection.matrix[3]) / projection.scale;
        const distance = 50 * Math.sqrt(1 - tilt * tilt);
        camera.position.set(focusX + distance * projection.sin, 50 * tilt, focusZ + distance * projection.cos);
        const subject = frame?.subject;
        fog.cutEnabled.value = subject && frame?.cutaway !== false ? 1 : 0;
        if (subject) fog.cutSubject.value.set(subject[0], frame?.units?.find(unit => unit.mine)?.downed ? .27 : .54,
          subject[1]);
        fog.cutRay.value.set(projection.sin * distance / 50, tilt, projection.cos * distance / 50);
        fog.cutRight.value.set(projection.cos, 0, -projection.sin);
        updateUnits(frame?.units ?? [], Math.atan2(projection.sin, projection.cos));
        camera.lookAt(focusX, 0, focusZ);
        camera.left = -w / (2 * projection.scale);
        camera.right = -camera.left;
        camera.top = h / (2 * projection.scale);
        camera.bottom = -camera.top;
        camera.far = 150;
        camera.updateProjectionMatrix();
        fog.effectIntensity.value.fill(0);
        if (presentation && frame?.presentation) {
          try {
            presentation.draw(frame.presentation);
            presentation.effects.illuminance.forEach(({ position, radius, intensity }, index) => {
              fog.effectLight.value[index].set(...position, radius);
              fog.effectIntensity.value[index] = Math.min(.56, intensity * .15);
            });
          } catch (error) {
            presentation.onError('FX scene', error);
            presentation.dispose();
            presentation = null;
          }
        }
        if (canvas.width !== pixelsX || canvas.height !== pixelsY) renderer.setSize(pixelsX, pixelsY, false);
        renderer.render(scene, camera);
        if (target) {
          target.setTransform(1, 0, 0, 1, 0, 0);
          target.clearRect(0, 0, pixelsX, pixelsY);
          target.drawImage(canvas, 0, 0);
        }
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
