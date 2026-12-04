import { createCache } from './registry.js';

const BUS_NAMES = ['ambience', 'effects', 'abilities', 'interface', 'tension', 'music'];
const db = value => Math.max(0, Math.min(1, value));

export class PresentationAudio {
  constructor({ onError = () => {}, voices = 12 } = {}) {
    this.onError = onError;
    this.voiceLimit = voices;
    this.voices = new Map();
    this.pending = new Map();
    this.buses = new Map();
    this.levels = { master: .7, ambience: .55, effects: .8, abilities: .8, interface: .65, tension: .38, music: .4 };
  }

  get ready() { return this.context?.state === 'running'; }
  get active() { return this.voices.size; }

  async resume() {
    if (this.disposed) return false;
    if (!this.context) {
      const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
      if (!Audio) throw new Error('Web Audio is unavailable');
      this.context = new Audio();
      this.master = this.context.createGain();
      this.master.gain.value = this.levels.master;
      const limiter = this.context.createDynamicsCompressor();
      limiter.threshold.value = -12;
      this.master.connect(limiter).connect(this.context.destination);
      for (const name of BUS_NAMES) {
        const node = this.context.createGain();
        node.gain.value = this.levels[name];
        node.connect(this.master);
        this.buses.set(name, node);
      }
      this.buffers = createCache(async path => {
        const response = await fetch(path);
        if (!response.ok) throw new Error(`Audio source unavailable (${response.status})`);
        return this.context.decodeAudioData(await response.arrayBuffer());
      });
    }
    await this.context.resume();
    return this.ready;
  }

  gain(bus, value) {
    this.levels[bus] = db(value);
    const node = bus === 'master' ? this.master : this.buses.get(bus);
    if (node) node.gain.setTargetAtTime(this.levels[bus], this.context.currentTime, .03);
  }

  listener([x, y, z]) {
    const listener = this.context?.listener;
    if (!listener) return;
    if (listener.positionX) {
      [listener.positionX.value, listener.positionY.value, listener.positionZ.value] = [x, y, z];
    } else listener.setPosition(x, y, z);
  }

  update(key, position, volume) {
    const voice = this.voices.get(key);
    if (!voice) return;
    if (position && voice.panner) {
      const [x, y, z] = position;
      const panner = voice.panner;
      if (panner.positionX) [panner.positionX.value, panner.positionY.value, panner.positionZ.value] = [x, y, z];
      else panner.setPosition(x, y, z);
    }
    if (volume !== undefined) voice.gain.gain.setTargetAtTime(db(volume), this.context.currentTime, .5);
  }

  async play(key, asset, options = {}) {
    if (!this.ready || this.voices.size + this.pending.size >= this.voiceLimit ||
      this.voices.has(key) || this.pending.has(key)) return false;
    const ticket = {};
    this.pending.set(key, ticket);
    try {
      const buffer = await this.buffers.get(asset.sources.ogg).catch(() => this.buffers.get(asset.sources.wav));
      if (!this.ready || this.pending.get(key) !== ticket) return false;
      const context = this.context;
      const loop = options.loop ?? asset.loop;
      const offset = options.offset ?? 0;
      if (!loop && offset >= buffer.duration) return false;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = loop;
      source.playbackRate.value = options.speed ?? 1;
      const gain = context.createGain();
      gain.gain.value = options.fade ? 0 : db(asset.gain * (options.gain ?? 1));
      if (options.fade) gain.gain.linearRampToValueAtTime(db(asset.gain * (options.gain ?? 1)),
        context.currentTime + options.fade);
      source.connect(gain);
      let panner;
      if (asset.spatial && options.position) {
        panner = context.createPanner();
        panner.distanceModel = 'inverse';
        panner.panningModel = 'equalpower';
        panner.refDistance = options.distance ?? 1.8;
        panner.maxDistance = 16;
        panner.rolloffFactor = 1.55;
        if (panner.positionX) {
          [panner.positionX.value, panner.positionY.value, panner.positionZ.value] = options.position;
        } else panner.setPosition(...options.position);
        gain.connect(panner);
      }
      (panner ?? gain).connect(this.buses.get(options.bus ?? asset.bus) ?? this.master);
      const voice = { source, gain, panner };
      source.onended = () => {
        if (this.voices.get(key) === voice) this.voices.delete(key);
        source.disconnect();
        gain.disconnect();
        panner?.disconnect();
      };
      this.voices.set(key, voice);
      source.start(0, offset % buffer.duration);
      return true;
    } catch (error) {
      this.onError(error);
      return false;
    } finally {
      if (this.pending.get(key) === ticket) this.pending.delete(key);
    }
  }

  stop(key, fade = 0) {
    this.pending.delete(key);
    const voice = this.voices.get(key);
    if (!voice) return;
    this.voices.delete(key);
    if (fade) {
      const now = this.context.currentTime;
      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setTargetAtTime(0, now, Math.max(.01, fade / 4));
    }
    voice.source.stop(this.context.currentTime + fade);
  }

  clear() {
    this.pending.clear();
    for (const key of this.voices.keys()) this.stop(key);
  }

  suspend() {
    this.clear();
    return this.context?.suspend();
  }

  dispose() {
    this.clear();
    this.disposed = true;
    this.buffers?.dispose();
    this.context?.close();
  }
}
