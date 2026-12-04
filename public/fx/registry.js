export const APPROVALS = Object.freeze(['unreviewed', 'testing', 'needs refinement', 'approved', 'rejected', 'deprecated']);
export const QUALITY = Object.freeze({
  low: Object.freeze({ instances: 12, particles: 10, lights: 1, range: 8, pixelRatio: 1, frameRate: 24, textureMiB: 24 }),
  standard: Object.freeze({ instances: 24, particles: 24, lights: 2, range: 11, pixelRatio: 1.25, frameRate: 30, textureMiB: 48 }),
  high: Object.freeze({ instances: 40, particles: 48, lights: 3, range: 15, pixelRatio: 1.75, frameRate: 60, textureMiB: 80 }),
});

const assetId = /^p\d{2}\.[a-z0-9_]+$/;
const urlPattern = /^\/fx\/library\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(?:png|webp|glb|ogg|wav)$/;
const finite = Number.isFinite;
const positive = n => finite(n) && n > 0;
const pair = value => Array.isArray(value) && value.length === 2 && value.every(finite);
const color = value => /^#[\da-f]{6}$/i.test(value);
const validFile = value => typeof value === 'string' && urlPattern.test(value);
const tags = ['lab', 'ambient', 'private', 'spatial', 'authorized', 'global'];
const trackKinds = ['animation', 'atlas', 'light', 'object_swap', 'particles', 'audio'];

function assertRule(condition, message) {
  if (!condition) throw new Error(message);
}

function validateSprite(asset) {
  const { size, frames, frameCount, frameSize, fps, pivot } = asset;
  assertRule(pair(size) && size.every(positive) && pair(frameSize) && frameSize.every(positive)
    && Array.isArray(frames) && frames.length && frameCount === frames.length && positive(fps) &&
    pair(pivot) && pivot.every(n => n >= 0 && n <= 1), 'Invalid sprite geometry or timing');
  for (const rect of frames) {
    assertRule(Array.isArray(rect) && rect.length === 4 && rect.every(Number.isInteger), 'Invalid frame rectangle');
    const [x, y, w, h] = rect;
    assertRule(x >= 0 && y >= 0 && w === frameSize[0] && h === frameSize[1] &&
      x + w <= size[0] && y + h <= size[1], 'Frame rectangle lies outside atlas');
  }
  if (asset.frameFiles) {
    assertRule(asset.frameFiles.length === frameCount && asset.frameFiles.every(validFile), 'Invalid individual frame list');
  }
  assertRule(Math.abs(frames.length / fps - asset.duration) < 1e-5 &&
    ['normal', 'additive'].includes(asset.blend) &&
    ['ground', 'billboard', 'world'].includes(asset.orientation), 'Invalid sprite options');
}

function validateSequence(sequence, assets) {
  assertRule(Array.isArray(sequence.tracks) && Array.isArray(sequence.dependencies)
    && assets.get(sequence.initial)?.type === 'model', 'Sequence requires tracks, dependencies and an initial object');
  for (const id of sequence.dependencies) assertRule(assets.has(id), `Unknown dependency ${id}`);
  for (const track of sequence.tracks) {
    assertRule(trackKinds.includes(track.kind) && finite(track.time) && track.time >= 0 && track.time < sequence.duration,
      'Invalid track or start time');
    if (track.duration !== undefined) assertRule(positive(track.duration) &&
      track.time + track.duration <= sequence.duration + .001, 'Track extends outside sequence');
    const type = { animation: 'rig', atlas: 'sprite', particles: 'sprite', object_swap: 'model', audio: 'audio' }[track.kind];
    if (type) assertRule(assets.get(track.asset)?.type === type && sequence.dependencies.includes(track.asset),
      `Invalid track dependency ${track.asset}`);
    if (track.kind === 'light') assertRule(color(track.color) && positive(track.duration), 'Invalid light track');
  }
}

export function validateRegistry(document) {
  assertRule(document?.version === 1 && Array.isArray(document.assets), 'Unsupported registry version');
  const assets = new Map();
  for (const asset of document.assets) {
    assertRule(asset && assetId.test(asset.id) && !assets.has(asset.id) && Number.isInteger(asset.pack) &&
      asset.pack > 0 && typeof asset.name === 'string' && typeof asset.category === 'string' &&
      APPROVALS.includes(asset.approval) && tags.includes(asset.visibility) && Object.hasOwn(QUALITY, asset.quality),
    `Invalid or duplicate asset ${asset?.id}`);
    try {
      if (asset.type !== 'model') {
        assertRule(positive(asset.duration) && typeof asset.loop === 'boolean', 'Invalid duration or loop flag');
      }
      if (['sprite', 'rig', 'model'].includes(asset.type)) {
        assertRule(validFile(asset.file) && positive(asset.scale), 'Invalid asset path or scale');
      }
      switch (asset.type) {
        case 'sprite': validateSprite(asset); break;
        case 'rig':
          assertRule(typeof asset.clip === 'string' && Array.isArray(asset.nodes), 'Invalid rig clip or attachments');
          break;
        case 'model':
          assertRule(Array.isArray(asset.nodes) && Number.isInteger(asset.triangles), 'Invalid model metadata');
          break;
        case 'audio':
          assertRule(validFile(asset.sources?.ogg) && validFile(asset.sources?.wav) && finite(asset.gain) &&
            asset.gain >= 0 && typeof asset.spatial === 'boolean' && typeof asset.bus === 'string', 'Invalid audio properties');
          break;
        case 'sequence': break;
        default: throw new Error('Unsupported asset type');
      }
    } catch (error) {
      throw new Error(`${asset.id}: ${error.message}`, { cause: error });
    }
    assets.set(asset.id, Object.freeze(asset));
  }
  for (const asset of assets.values()) if (asset.type === 'sequence') validateSequence(asset, assets);
  return assets;
}

export const DEFAULT_SETTINGS = Object.freeze({
  speed: 1, scale: 1, x: 0, y: 0, z: 0, rotation: 0, opacity: 1,
  intensity: 1, color: '#ffffff', blend: 'asset', density: 1, duration: 1,
  radius: 2.1, volume: .65, distance: 2, fade: .15, anchor: 'asset', emission: 1,
  orientation: 'asset',
});

const limits = {
  speed: [.1, 3], scale: [.1, 4], x: [-5, 5], y: [-.5, 4], z: [-5, 5], rotation: [-180, 180],
  opacity: [0, 1], intensity: [0, 3], density: [0, 2], duration: [.25, 3], radius: [.25, 6],
  volume: [0, 1], distance: [.4, 12], fade: [0, 1], emission: [.25, 3],
};

export function presentationSettings(input = {}) {
  const values = { ...DEFAULT_SETTINGS };
  for (const [key, [min, max]] of Object.entries(limits)) {
    if (finite(input[key])) values[key] = Math.max(min, Math.min(max, input[key]));
  }
  if (color(input.color)) values.color = input.color;
  if (['asset', 'additive', 'normal'].includes(input.blend)) values.blend = input.blend;
  if (['asset', 'billboard', 'ground', 'world'].includes(input.orientation)) values.orientation = input.orientation;
  if (typeof input.anchor === 'string' && /^\w{1,40}$/.test(input.anchor)) values.anchor = input.anchor;
  return values;
}

export function parsePreset(input, registry) {
  assertRule(input?.version === 1 && registry.has(input.asset) && APPROVALS.includes(input.approval),
    'Unknown asset, status, or preset version');
  const tracks = {};
  const sequence = registry.get(input.asset);
  for (const [index, tuning] of Object.entries(input.tracks ?? {})) {
    const track = sequence.tracks?.[Number(index)];
    assertRule(track && String(Number(index)) === index && tuning && typeof tuning === 'object', 'Unknown preset track');
    tracks[index] = { settings: presentationSettings(tuning.settings),
      enabled: tuning.enabled !== false, ...(finite(tuning.time) &&
        { time: Math.max(0, Math.min(sequence.duration - .001, tuning.time)) }) };
  }
  return { version: 1, asset: input.asset, approval: input.approval, settings: presentationSettings(input.settings), tracks };
}

export function createCache(load, release = () => {}) {
  const entries = new Map();
  let disposed = false;
  return {
    get(key) {
      if (disposed) return Promise.reject(new Error('Asset cache is closed'));
      if (!entries.has(key)) {
        const pending = Promise.resolve().then(() => load(key)).then(value => {
          if (disposed) {
            release(value);
            throw new Error('Asset cache closed during load');
          }
          return value;
        }, error => {
          if (entries.get(key) === pending) entries.delete(key);
          throw error;
        });
        entries.set(key, pending);
      }
      return entries.get(key);
    },
    drop(key) {
      const entry = entries.get(key);
      if (!entry) return;
      entries.delete(key);
      entry.then(release, () => {});
    },
    dispose() {
      if (disposed) return;
      for (const entry of entries.values()) entry.then(release, () => {});
      entries.clear();
      disposed = true;
    },
  };
}

export async function loadRegistry(signal) {
  const response = await fetch('/fx/library/registry.json', { signal });
  if (!response.ok) throw new Error(`FX registry request failed (${response.status})`);
  return validateRegistry(await response.json());
}
