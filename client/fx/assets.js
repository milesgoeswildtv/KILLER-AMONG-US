import { LinearFilter, SRGBColorSpace, TextureLoader } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCache } from '../../public/fx/registry.js';

function disposeModel(model) {
  const resources = new Set();
  model.scene.traverse(node => {
    if (!node.isMesh) return;
    resources.add(node.geometry);
    if (node.isSkinnedMesh) node.skeleton.dispose();
    for (const material of [].concat(node.material)) {
      resources.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) resources.add(value);
    }
  });
  for (const resource of resources) {
    resource.dispose();
    resource.image?.close?.();
  }
}

export class PresentationAssets {
  constructor(onReady, onError, shade = () => {}) {
    const images = new TextureLoader();
    const gltf = new GLTFLoader();
    this.textureCache = createCache(async path => {
      const texture = await images.loadAsync(path);
      texture.colorSpace = SRGBColorSpace;
      texture.generateMipmaps = false;
      texture.minFilter = LinearFilter;
      texture.magFilter = LinearFilter;
      texture.needsUpdate = true;
      return texture;
    }, texture => texture.dispose());
    this.modelCache = createCache(async path => {
      const model = await gltf.loadAsync(path);
      const materials = new Set();
      model.scene.traverse(node => {
        if (node.isMesh) for (const material of [].concat(node.material)) materials.add(material);
      });
      for (const material of materials) shade(material);
      return model;
    }, disposeModel);
    this.ready = new Map();
    this.models = new Map();
    this.onReady = onReady;
    this.onError = onError;
    this.lastUsed = new Map();
  }

  load(path, type) {
    const store = type === 'model' ? this.models : this.ready;
    if (!store.has(path)) {
      store.set(path, null);
      const cache = type === 'model' ? this.modelCache : this.textureCache;
      cache.get(path).then(value => {
        if (this.disposed) return;
        store.set(path, value);
        this.onReady();
      }, error => {
        if (this.disposed) return;
        // Leave a failed request dormant until retry or a new scene to avoid retrying every frame.
        this.onError(path, error);
      });
    }
    return store.get(path);
  }

  texture(path) {
    this.lastUsed.set(path, performance.now());
    return this.load(path, 'texture');
  }
  model(path) { return this.load(path, 'model'); }

  preload(asset, registry, loose = false) {
    if (asset.type === 'sequence') {
      for (const id of asset.dependencies) this.preload(registry.get(id), registry);
    } else if (asset.type === 'sprite') {
      for (const path of loose && asset.frameFiles ? asset.frameFiles : [asset.file]) this.texture(path);
    } else if (asset.type === 'rig' || asset.type === 'model') this.model(asset.file);
  }

  get textureBytes() {
    let bytes = 0;
    for (const texture of this.ready.values()) if (texture?.image) {
      bytes += texture.image.width * texture.image.height * 4;
    }
    return bytes;
  }

  trimTextures(maximum) {
    let total = this.textureBytes;
    if (total <= maximum) return;
    const eligible = performance.now() - 3000;
    const oldest = [...this.lastUsed].sort((a, b) => a[1] - b[1]);
    for (const [path, time] of oldest) {
      if (total <= maximum || time > eligible) break;
      const texture = this.ready.get(path);
      if (!texture?.image) continue;
      total -= texture.image.width * texture.image.height * 4;
      this.lastUsed.delete(path);
      this.ready.delete(path);
      this.textureCache.drop(path);
    }
  }

  dispose() {
    this.disposed = true;
    this.textureCache.dispose();
    this.modelCache.dispose();
    this.models.clear();
    this.ready.clear();
    this.lastUsed.clear();
  }
}
