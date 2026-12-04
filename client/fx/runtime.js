import { Vector3 } from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { PresentationAudio } from '../../public/fx/audio.js';
import { loadRegistry, parsePreset, presentationSettings, QUALITY } from '../../public/fx/registry.js';
import { sequenceFrame } from '../../public/fx/timeline.js';
import { CharacterAnimation } from './animation.js';
import { PresentationAssets } from './assets.js';
import { Effects } from './effects.js';
import { objectPose } from './objects.js';

const v = new Vector3();
const ambient = {
  after: 'nightclub_bass', casino: 'casino_machinery', workshop: 'workshop_machinery',
  kitchen: 'kitchen_extractor', control: 'electrical_hum', corridor: 'corridor_air',
};
export async function createPresentation(scene, camera, options) {
  const registry = await loadRegistry(options.signal);
  let presets = new Map();
  try {
    const response = await fetch('/fx/presets.json', { signal: options.signal });
    if (response.ok) {
      presets = new Map((await response.json()).map(input => parsePreset(input, registry))
        .filter(preset => preset.approval === 'approved').map(preset => [preset.asset, preset]));
    }
  } catch (error) {
    if (options.signal.aborted) throw error;
    options.onError?.('Approved presets', error);
  }
  return new Presentation(scene, camera, registry, presets, options);
}

export class Presentation {
  constructor(scene, camera, registry, presets, {
    signal, invalidate = () => {}, onError = () => {}, shade, tier = 'standard', allowPrototype = false, editing = false,
  }) {
    this.scene = scene;
    this.camera = camera;
    this.registry = registry;
    this.presets = presets;
    this.invalidate = invalidate;
    this.onError = onError;
    this.allowPrototype = allowPrototype;
    this.editing = editing;
    this.models = new Map();
    this.soundKeys = new Set();
    this.store = new PresentationAssets(invalidate, onError, shade);
    this.effects = new Effects(scene, camera, path => this.store.texture(path), tier);
    this.tier = tier;
    this.audio = new PresentationAudio({ onError: error => onError('Audio', error) });
    this.abort = () => this.dispose();
    this.signal = signal;
    signal.addEventListener('abort', this.abort, { once: true });
  }

  get limits() { return QUALITY[this.tier]; }

  setTier(tier) {
    if (!QUALITY[tier] || tier === this.tier) return;
    this.tier = tier;
    this.effects.configureLights(tier);
  }

  available(id) {
    const asset = this.registry.get(id);
    return asset && (this.allowPrototype || asset.approval === 'approved' || this.presets.has(id)) ? asset : null;
  }

  preload(id, loose) {
    const asset = this.available(id);
    if (asset) this.store.preload(asset, this.registry, loose);
  }

  selectModel(key, id, position, tuning, clipTime = 0, overrides = {}) {
    const asset = this.available(id);
    if (!asset) return;
    const source = this.store.model(asset.file);
    if (!source) return;
    this.currentModels.add(key);
    const settings = presentationSettings(tuning);
    let model = this.models.get(key);
    if (model?.id !== id) {
      if (model) this.removeModel(key, model);
      const root = clone(source.scene);
      model = { id, root };
      if (asset.type === 'rig') {
        model.animation = new CharacterAnimation(root, [...source.animations, ...(overrides.extraClips ?? [])]);
        model.animation.play(asset.clip, { loop: overrides.loop ?? asset.loop, fade: settings.fade });
      }
      this.scene.add(root);
      this.models.set(key, model);
    }
    model.root.position.set(position[0] + settings.x, position[1] + settings.y, position[2] + settings.z);
    model.root.rotation.y = settings.rotation * Math.PI / 180;
    model.root.scale.setScalar(asset.scale * settings.scale);
    const pivot = overrides.pivot;
    if (pivot) {
      const joint = model.root.getObjectByName(pivot.name);
      if (joint) joint.rotation[pivot.axis] = pivot.angle;
    }
    if (model.animation) {
      if (overrides.samples) model.animation.blendPose(overrides.samples);
      else model.animation.pose(clipTime * settings.speed, overrides.loop ?? asset.loop);
    }
    return model.root;
  }

  removeModel(key, { root, animation }) {
    this.models.delete(key);
    this.scene.remove(root);
    animation?.dispose();
    root.traverse(node => { if (node.isSkinnedMesh) node.skeleton.dispose(); });
  }

  sound(key, id, position, age, settings, options = {}) {
    this.wantedSounds.add(key);
    this.playCue(key, id, position, age, settings, options);
  }

  playCue(key, id, position, age = 0, settings = presentationSettings({ volume: .65 }), options = {}) {
    if (this.soundKeys.has(key) || !this.audio.ready) return;
    const asset = this.available(id);
    if (asset?.type !== 'audio') return;
    this.soundKeys.add(key);
    this.audio.play(key, asset, { position, offset: age * settings.speed, gain: settings.volume, speed: settings.speed,
      distance: settings.distance, ...options });
  }

  anchor(root, name, fallback) {
    const node = name && root?.getObjectByName(name);
    return node ? node.getWorldPosition(v).toArray() : fallback;
  }

  trackSequence(item, time, position, entry) {
    const sequence = this.available(item.id);
    const preset = this.presets.get(sequence.id);
    const tracks = item.tracks ?? preset?.tracks;
    const { object, active } = sequenceFrame(sequence, time, this.registry, { charred: item.charred, tracks });
    const settings = presentationSettings({ ...preset?.settings, ...item.settings });
    const root = this.selectModel(entry + ':object', object, position, { ...settings, x: 0, y: 0, z: 0 });
    const actor = item.actor ?? [position[0], position[1], position[2] - .86];
    const animationTrack = active.find(track => track.kind === 'animation');
    const actorKey = entry + ':actor';
    if (item.showRig !== false) {
      const animation = this.available('p10.sam_gesture');
      const idle = this.available('p09.idle');
      const idleSource = idle && this.store.model(idle.file);
      const rotation = Math.atan2(position[0] - actor[0], position[2] - actor[2]) * 180 / Math.PI;
      if (animation && idleSource) {
        const age = animationTrack?.age ?? 0;
        const fade = animationTrack?.settings?.fade ?? settings.fade;
        const weight = !animationTrack ? 0 : fade
          ? Math.min(1, age / fade, (animationTrack.length - age) / fade) : 1;
        const samples = [
          { name: animation.clip, time: age * (animationTrack?.settings?.speed ?? 1), weight },
          { name: idle.clip, time, weight: 1 - weight, loop: true },
        ];
        this.selectModel(actorKey, animation.id, actor, { ...animationTrack?.settings, rotation }, age,
          { extraClips: idleSource.animations.filter(clip => clip.name === idle.clip), samples });
      }
    }
    for (const track of active) {
      const tuning = presentationSettings({ ...settings, x: 0, y: 0, z: 0, ...track.settings });
      const fallbackY = track.anchor === 'fx_debris' ? .24 : track.anchor === 'fx_smoke' ? .58 : .39;
      const anchor = this.anchor(root, tuning.anchor === 'asset' ? track.anchor : tuning.anchor,
        [position[0], position[1] + fallbackY, position[2]]);
      const asset = this.available(track.asset);
      if (track.kind === 'atlas' && asset) {
        const size = track.asset === 'p02.smoke' ? .93 : track.asset === 'p03.copper_sparks' ? .73 : .90;
        this.effects.sprite(asset, anchor, track.age, { ...tuning, scale: tuning.scale * size });
      } else if (track.kind === 'particles' && asset) {
        this.effects.particles(asset, anchor, track.age, track.length, tuning);
      } else if (track.kind === 'light') {
        const envelope = Math.min(1, track.age * 5, (track.length - track.age) * 1.8);
        this.effects.light(anchor, { color: tuning.color === '#ffffff' ? track.color : tuning.color, radius: tuning.radius,
          intensity: 4.2 * tuning.intensity * envelope * (item.reducedMotion ? 1 : .94 + .06 * Math.sin(track.age * 34)) });
      } else if (track.kind === 'audio' && item.playing) {
        this.sound(entry + ':' + track.index, track.asset, anchor, track.age, tuning,
          { bus: 'abilities', speed: tuning.speed * (item.timelineSpeed ?? 1) });
      }
    }
  }

  draw({ anchor, items, ambience, tension = 0 }) {
    if (this.disposed) return;
    this.currentModels = new Set();
    this.wantedSounds = new Set();
    this.effects.begin(anchor);
    this.audio.listener(anchor);
    for (const item of items.slice(0, this.limits.instances)) {
      const asset = this.available(item.id);
      if (!asset) continue;
      const entry = item.key ?? item.id;
      const preset = this.presets.get(asset.id)?.settings;
      const settings = presentationSettings(this.editing ? { ...preset, ...item.settings } : { ...item.settings, ...preset });
      const time = item.time ?? 0;
      const where = item.position ?? anchor;
      if (!this.effects.within(where)) continue;
      if (asset.type === 'sequence') {
        this.trackSequence(item, time * settings.speed, where, entry);
      } else if (asset.type === 'sprite') {
        if (item.emitter) this.effects.particles(asset, where, time % 1.35, 1.35, settings);
        else this.effects.sprite(asset, where, time, settings, item);
        if (item.light) {
          const [x, y, z] = where;
          const origin = [x + settings.x, y + settings.y + .5, z + settings.z];
          this.effects.light(origin, { color: settings.color, radius: settings.radius, intensity: settings.intensity * 2.4,
            ...(item.spot && { target: [origin[0], .03, origin[2] + 1.15] }) });
        }
      } else if (asset.type === 'model' || asset.type === 'rig') {
        const pose = objectPose(asset.id, item.state, time, id => {
          const variant = this.available(id);
          return variant && this.store.model(variant.file)?.scene;
        });
        const root = this.selectModel(entry, pose.id, where, settings, time, { ...item, pivot: pose.pivot });
        if (this.editing && settings.anchor !== 'asset' && root?.getObjectByName(settings.anchor)) {
          const focus = this.anchor(root, settings.anchor);
          this.effects.sprite(this.registry.get('p05.ambient_halo'), focus, time,
            { scale: .17, color: '#e5ba79', opacity: .7 });
        }
      } else if (item.playing) {
        this.sound(entry, item.id, where, time, settings, { loop: item.loop ?? asset.loop,
          gain: settings.volume * Math.min(1, 2 / settings.distance), speed: item.timelineSpeed ?? settings.speed });
      }
    }
    if (ambience) {
      const options = presentationSettings({ volume: .54 });
      this.sound('ambience:base', 'p11.ventilation', anchor, 0, options, { fade: .75 });
      this.audio.update('ambience:base', anchor);
      if (ambient[ambience]) this.sound('ambience:' + ambience, 'p11.' + ambient[ambience], anchor, 0, options, { fade: .75 });
      if (tension > 0) {
        const volume = tension * .18;
        this.sound('ambience:tension', 'p11.tension_drone', anchor, 0, options, { fade: .75, gain: volume });
        this.audio.update('ambience:tension', undefined, (this.registry.get('p11.tension_drone')?.gain ?? 1) * volume);
      }
    }
    for (const [key, model] of this.models) if (!this.currentModels.has(key)) this.removeModel(key, model);
    for (const key of this.soundKeys) if (!this.wantedSounds.has(key)) {
      this.audio.stop(key, key.startsWith('ambience:') ? .75 : 0);
      this.soundKeys.delete(key);
    }
    this.effects.end();
    this.store.trimTextures(this.limits.textureMiB * 1048576);
  }

  get stats() {
    return { instances: (this.effects.usedSprites ?? 0) + this.models.size, particles: this.effects.usedParticles ?? 0,
      lights: this.effects.usedLights ?? 0, animations: [...this.models.values()].filter(model => model.animation).length,
      audio: this.audio.active, textures: this.store.textureBytes };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.signal.removeEventListener('abort', this.abort);
    for (const [key, model] of this.models) this.removeModel(key, model);
    this.effects.dispose();
    this.store.dispose();
    this.audio.dispose();
  }
}
