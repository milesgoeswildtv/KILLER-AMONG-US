import {
  BoxGeometry, CanvasTexture, Color, DirectionalLight, HemisphereLight, LinearFilter,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, OrthographicCamera, PlaneGeometry, Scene,
  SRGBColorSpace, TextureLoader, WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const HIGHLIGHT_RESOLUTION = 36;

export function canvasTexture(canvas, displayColor = true) {
  const texture = new CanvasTexture(canvas);
  if (displayColor) texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

function useBoardLighting(material, fog) {
  if (!fog) return;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, fog);
    shader.vertexShader = 'varying vec2 vBoardPosition;\n' + shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      '#include <worldpos_vertex>\n vBoardPosition = (modelMatrix * vec4(transformed, 1.0)).xz;',
    );
    shader.fragmentShader = `
      uniform sampler2D roomShadow;
      uniform sampler2D roomLantern;
      uniform vec2 boardSize;
      varying vec2 vBoardPosition;
    ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec2 boardUv = vec2(vBoardPosition.x / boardSize.x, 1.0 - vBoardPosition.y / boardSize.y);
      vec4 shadow = texture2D(roomShadow, boardUv);
      vec4 lantern = texture2D(roomLantern, boardUv);
      outgoingLight = mix(outgoingLight, shadow.rgb, shadow.a * 0.93);
      outgoingLight += lantern.rgb * lantern.a * 0.24;
      #include <opaque_fragment>
    `);
  };
}

export async function loadRoom(asset, [col, row, width, height], doors, map, lighting, onContextLost, signal) {
  const x = col - 1;
  const z = row - 1;
  const canvas = document.createElement('canvas');
  if (signal.aborted || !canvas.getContext('webgl2', { alpha: true, antialias: true })) return null;
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0);
  const scene = new Scene();
  const camera = new OrthographicCamera();
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  let disposed = false;

  function dispose() {
    if (disposed) return;
    disposed = true;
    signal.removeEventListener('abort', dispose);
    canvas.removeEventListener('webglcontextlost', lost);
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const texture of textures) {
      texture.dispose();
      texture.image?.close?.();
    }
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
    const [model, irradiance] = await Promise.all([
      new GLTFLoader().loadAsync(asset + 'room.glb'),
      new TextureLoader().loadAsync(asset + 'irradiance.png'),
    ]);
    textures.add(irradiance);
    irradiance.colorSpace = SRGBColorSpace;
    irradiance.channel = 1;
    irradiance.flipY = false;
    irradiance.needsUpdate = true;
    model.scene.position.set(x, 0, z);
    scene.add(model.scene);
    const fog = lighting && {
      roomShadow: { value: canvasTexture(lighting.dark.texture) },
      roomLantern: { value: canvasTexture(lighting.warm.texture) },
      boardSize: { value: [map.width, map.height] },
    };
    if (fog) {
      textures.add(fog.roomShadow.value);
      textures.add(fog.roomLantern.value);
    }
    model.scene.traverse(node => {
      if (!node.isMesh) return;
      geometries.add(node.geometry);
      const material = node.material;
      materials.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
      material.lightMap = irradiance;
      material.lightMapIntensity = 0.66;
      useBoardLighting(material, fog);
    });
    if (disposed) {
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      for (const texture of textures) {
        texture.dispose();
        texture.image?.close?.();
      }
      return null;
    }
    scene.add(new HemisphereLight(0xffeee0, 0x555263, 0.84));
    const key = new DirectionalLight(0xffddba, 1.46);
    key.position.set(3, 8, 5);
    scene.add(key);
    const fill = new DirectionalLight(0xc3d2fa, 0.37);
    fill.position.set(-4, 6, -3);
    scene.add(fill);

    function mesh(geometry, material, px, py, pz) {
      geometries.add(geometry);
      materials.add(material);
      const node = new Mesh(geometry, material);
      node.position.set(px, py, pz);
      scene.add(node);
      return node;
    }
    const gate = new MeshStandardMaterial({
      color: new Color('#432b25'), roughness: 0.67, metalness: 0.29,
    });
    const brass = new MeshStandardMaterial({
      color: new Color('#a87946'), emissive: new Color('#472810'), roughness: 0.51, metalness: 0.35,
    });
    useBoardLighting(gate, fog);
    useBoardLighting(brass, fog);
    const thresholds = doors.map(edge => {
      const mx = edge.x + edge.w / 2;
      const mz = edge.y + edge.h / 2;
      const barrier = mesh(new BoxGeometry(edge.w, 0.51, edge.h), gate, mx, 0.255, mz);
      const sill = mesh(new BoxGeometry(edge.nx ? 0.09 : 0.84, 0.008, edge.nx ? 0.84 : 0.09),
        brass, mx, 0.004, mz);
      return { edge, barrier, sill };
    });
    const overlay = document.createElement('canvas');
    overlay.width = width * HIGHLIGHT_RESOLUTION;
    overlay.height = height * HIGHLIGHT_RESOLUTION;
    const ink = overlay.getContext('2d');
    const marks = canvasTexture(overlay);
    textures.add(marks);
    const floor = mesh(new PlaneGeometry(width, height),
      new MeshBasicMaterial({ map: marks, transparent: true, depthWrite: false, toneMapped: false }),
      x + width / 2, 0.012, z + height / 2);
    floor.rotation.x = -Math.PI / 2;
    let previousLight;
    let previousMarks;

    return {
      dispose,
      draw(target, projection, size, routing, lightStamp, highlightKey, drawHighlights) {
        if (disposed) return;
        const [w, h, pixelsX, pixelsY] = size;
        const sx = pixelsX / w;
        const sy = pixelsY / h;
        const points = [];
        for (const px of [x - 0.1, x + width + 0.1]) for (const pz of [z - 0.1, z + height + 0.1]) {
          points.push(projection.point(px, pz, -0.16), projection.point(px, pz, 0.88));
        }
        const left = Math.max(0, Math.floor(Math.min(...points.map(p => p[0])) * sx) - 1);
        const right = Math.min(pixelsX, Math.ceil(Math.max(...points.map(p => p[0])) * sx) + 1);
        const top = Math.max(0, Math.floor(Math.min(...points.map(p => p[1])) * sy) - 1);
        const bottom = Math.min(pixelsY, Math.ceil(Math.max(...points.map(p => p[1])) * sy) + 1);
        if (right <= left || bottom <= top) return;

        if (fog && lightStamp !== previousLight) {
          fog.roomShadow.value.needsUpdate = true;
          fog.roomLantern.value.needsUpdate = true;
          previousLight = lightStamp;
        }
        if (highlightKey !== previousMarks) {
          ink.setTransform(1, 0, 0, 1, 0, 0);
          ink.clearRect(0, 0, overlay.width, overlay.height);
          ink.setTransform(HIGHLIGHT_RESOLUTION, 0, 0, HIGHLIGHT_RESOLUTION,
            -x * HIGHLIGHT_RESOLUTION, -z * HIGHLIGHT_RESOLUTION);
          drawHighlights(ink);
          marks.needsUpdate = true;
          previousMarks = highlightKey;
        }
        for (const { edge, barrier, sill } of thresholds) {
          const open = edge.side === 'both' || edge.side === routing;
          barrier.visible = !open;
          sill.visible = open;
        }

        // Match the tabletop's oblique projection rather than using a second camera control.
        const [focusX, focusZ] = projection.ground(w / 2, h / 2);
        const tilt = Math.hypot(projection.matrix[1], projection.matrix[3]) / projection.scale;
        const distance = 50 * Math.sqrt(1 - tilt * tilt);
        camera.position.set(focusX + distance * projection.sin, 50 * tilt,
          focusZ + distance * projection.cos);
        camera.lookAt(focusX, 0, focusZ);
        camera.left = -w / (2 * projection.scale);
        camera.right = -camera.left;
        camera.top = h / (2 * projection.scale);
        camera.bottom = -camera.top;
        camera.far = 150;
        camera.setViewOffset(pixelsX, pixelsY, left, top, right - left, bottom - top);
        if (canvas.width !== right - left || canvas.height !== bottom - top) {
          renderer.setSize(right - left, bottom - top, false);
        }
        renderer.render(scene, camera);
        target.save();
        target.setTransform(1, 0, 0, 1, 0, 0);
        target.drawImage(canvas, left, top);
        target.restore();
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
