import {
  AdditiveBlending, Color, DoubleSide, Group, Mesh, MeshBasicMaterial, NormalBlending, PlaneGeometry,
  PointLight, SpotLight, Vector3, Vector4,
} from 'three';
import { atlasUV, clipFrame } from '../../public/fx/timeline.js';
import { presentationSettings, QUALITY } from '../../public/fx/registry.js';

const Y = new Vector3(0, 1, 0);
const RECT = [0, 0, 1, 1];
const tau = Math.PI * 2;

function makeSprite(geometry) {
  const rect = new Vector4(0, 0, 1, 1);
  const material = new MeshBasicMaterial({
    transparent: true, alphaTest: .012, depthTest: true, depthWrite: false, side: DoubleSide,
    toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1,
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.fxRect = { value: rect };
    shader.vertexShader = 'uniform vec4 fxRect;\n' + shader.vertexShader.replace('#include <uv_vertex>', `
      #include <uv_vertex>
      #ifdef USE_MAP
        vMapUv = vMapUv * fxRect.zw + fxRect.xy;
      #endif
    `);
  };
  const sprite = new Mesh(geometry, material);
  const root = new Group();
  root.add(sprite);
  root.visible = false;
  return { root, sprite, rect, material };
}

export class Effects {
  constructor(scene, camera, texture, tier = 'standard') {
    this.scene = scene;
    this.camera = camera;
    this.texture = texture;
    this.limit = QUALITY[tier];
    this.geometry = new PlaneGeometry(1, 1);
    this.sprites = [];
    this.lights = [];
    this.tint = new Color();
    this.configureLights(tier);
  }

  configureLights(tier) {
    this.limit = QUALITY[tier];
    while (this.lights.length > this.limit.lights) {
      const { point, spot } = this.lights.pop();
      this.scene.remove(point, spot, spot.target);
      point.dispose();
      spot.dispose();
    }
    while (this.lights.length < this.limit.lights) {
      const point = new PointLight('#ff8b35', 0, 2.1, 2);
      const spot = new SpotLight('#ff8b35', 0, 2.1, .48, .62, 2);
      point.visible = false;
      spot.visible = false;
      this.lights.push({ point, spot });
      this.scene.add(point, spot, spot.target);
    }
  }

  begin(anchor) {
    this.anchor = anchor;
    this.usedSprites = 0;
    this.usedLights = 0;
    this.usedParticles = 0;
    this.illuminance = [];
  }

  within(position) {
    return Math.hypot(position[0] - this.anchor[0], position[2] - this.anchor[2]) <= this.limit.range;
  }

  sprite(asset, position, time, overrides, { loop, loose = false, particle = false } = {}) {
    if (!this.within(position) || this.usedSprites >= this.limit.instances ||
        (particle && this.usedParticles >= this.limit.particles)) return;
    const settings = presentationSettings(overrides);
    const frame = clipFrame(asset, time * settings.speed, loop);
    const useFrame = Boolean(loose && asset.frameFiles);
    const texture = this.texture(useFrame ? asset.frameFiles[frame] : asset.file);
    if (!texture) return;
    const index = this.usedSprites++;
    if (particle) this.usedParticles++;
    if (!this.sprites[index]) {
      this.sprites[index] = makeSprite(this.geometry);
      this.scene.add(this.sprites[index].root);
    }
    const { root, sprite, rect, material } = this.sprites[index];
    if (material.map !== texture) {
      if (!material.map) material.needsUpdate = true;
      material.map = texture;
    }
    rect.set(...(useFrame ? RECT : atlasUV(asset.size, asset.frames[frame])));
    const [x, y, z] = position;
    root.position.set(x + settings.x, y + settings.y, z + settings.z);
    const width = asset.scale * settings.scale * asset.frameSize[0] / asset.frameSize[1];
    const height = asset.scale * settings.scale;
    sprite.scale.set(width, height, 1);
    sprite.position.set((.5 - asset.pivot[0]) * width, (asset.pivot[1] - .5) * height, 0);
    const orientation = settings.orientation === 'asset' ? asset.orientation : settings.orientation;
    const rotation = settings.rotation * Math.PI / 180;
    if (orientation === 'ground') root.rotation.set(-Math.PI / 2, 0, rotation);
    else if (orientation === 'world') root.rotation.set(0, rotation, 0);
    else {
      const yaw = Math.atan2(this.camera.position.x - this.anchor[0], this.camera.position.z - this.anchor[2]);
      root.quaternion.setFromAxisAngle(Y, yaw + rotation);
    }
    const blend = settings.blend === 'asset' ? asset.blend : settings.blend;
    material.blending = blend === 'additive' ? AdditiveBlending : NormalBlending;
    material.opacity = Math.min(1, (asset.opacity ?? 1) * settings.opacity * settings.intensity);
    material.color.set(asset.color ?? '#ffffff').multiply(this.tint.set(settings.color));
    root.visible = true;
  }

  particles(asset, position, age, length, overrides) {
    const settings = presentationSettings(overrides);
    const total = Math.min(this.limit.particles, Math.floor(12 * settings.density));
    const [x, y, z] = position;
    for (let i = 0; i < total; i++) {
      const phase = age * settings.emission - i * .055;
      if (phase < 0 || phase >= 1.3) continue;
      const angle = i * 2.39996 % tau;
      const spread = .1 + (i % 4) * .08;
      const life = phase / 1.3;
      this.sprite(asset, [x + Math.cos(angle) * spread * life, y + phase * (.28 + i % 3 * .13),
        z + Math.sin(angle) * spread * life], phase, {
        ...settings, scale: settings.scale * (.055 + i % 4 * .012),
        opacity: settings.opacity * Math.max(0, Math.min(1, (length - age) * 3)) * (1 - life),
      }, { particle: true });
    }
  }

  light(position, { color = '#ff8b35', radius = 2.1, intensity = 1, target } = {}) {
    if (intensity <= 0 || !this.within(position) || this.usedLights >= this.limit.lights) return;
    const index = this.usedLights++;
    const { point, spot } = this.lights[index];
    point.visible = !target;
    spot.visible = Boolean(target);
    const light = target ? spot : point;
    if (target) spot.target.position.set(...target);
    light.position.set(...position);
    light.color.set(color);
    light.distance = radius;
    // Point lights illuminate nearby materials without a shadow-map pass.
    light.intensity = intensity;
    this.illuminance.push({ position, radius, intensity });
  }

  end() {
    for (let i = this.usedSprites; i < this.sprites.length; i++) this.sprites[i].root.visible = false;
    for (let i = this.usedLights; i < this.lights.length; i++) {
      this.lights[i].point.visible = false;
      this.lights[i].spot.visible = false;
    }
  }

  dispose() {
    for (const { root, material } of this.sprites) {
      this.scene.remove(root);
      material.dispose();
    }
    for (const { point, spot } of this.lights) {
      this.scene.remove(point, spot, spot.target);
      point.dispose();
      spot.dispose();
    }
    this.geometry.dispose();
    this.sprites.length = 0;
    this.lights.length = 0;
  }
}
