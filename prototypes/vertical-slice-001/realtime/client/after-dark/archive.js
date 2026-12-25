import { categoryWeights, scenes } from './manifest.js';

const mediaBase = import.meta.env?.BASE_URL ?? '/realtime/';
export const mediaURL = path => mediaBase + 'assets/' + path;
const imageTypes = new Set(['image', 'animated', 'video', 'sprite', 'procedural']);
export const eligibleScenes = (list, quality) => list.filter(scene =>
  scene.enabled !== false && scene.id && imageTypes.has(scene.type) && (scene.type === 'procedural' || scene.src) &&
  !(quality === 'light' && scene.tier === 'high' && !scene.poster));

export function shuffleArchive(list, random = Math.random) {
  let bag = [];
  let previous;
  const exposure = new Map();
  return {
    next({ opening = false } = {}) {
      if (!bag.length) bag = list.slice();
      let pool = bag.filter(scene => scene.id !== previous);
      if (opening) {
        const openings = pool.filter(scene => scene.opening);
        if (openings.length) pool = openings;
        else if (pool.some(scene => scene.category === 'character')) pool = pool.filter(scene => scene.category === 'character');
      }
      if (!pool.length) pool = bag;
      const weights = pool.map(scene => {
        const viewed = (scene.characters ?? []).reduce((sum, id) => sum + (exposure.get(id) ?? 0), 0);
        return Math.max(.001, scene.weight ?? 1) * (categoryWeights[scene.category] ?? 1) / (1 + viewed * .2);
      });
      let ticket = random() * weights.reduce((sum, w) => sum + w, 0);
      const chosen = pool.find((_, i) => (ticket -= weights[i]) < 0) ?? pool.at(-1);
      if (!chosen) return undefined;
      previous = chosen.id;
      bag.splice(bag.indexOf(chosen), 1);
      for (const id of chosen.characters ?? []) exposure.set(id, (exposure.get(id) ?? 0) + 1);
      return chosen;
    },
  };
}

function image(path, css) {
  const el = new Image();
  el.className = css;
  el.alt = '';
  el.decoding = 'async';
  el.src = mediaURL(path);
  return el;
}

function visual(scene, limited) {
  if (scene.type === 'video' && !limited) {
    const video = document.createElement('video');
    video.className = 'archive-media';
    video.muted = video.playsInline = true;
    if (scene.poster) video.poster = mediaURL(scene.poster);
    for (const entry of [scene.src].flat()) {
      const source = document.createElement('source');
      source.src = mediaURL(entry);
      video.append(source);
    }
    return video;
  }
  if (scene.type === 'sprite' && !limited) {
    const sprite = document.createElement('div');
    sprite.className = 'archive-media archive-sprite';
    sprite.style.backgroundImage = 'url("' + mediaURL(scene.src) + '")';
    const frames = Math.max(2, Number(scene.frames) || 2);
    sprite.style.setProperty('--frames', frames - 1);
    sprite.style.setProperty('--sheet', frames * 100 + '%');
    sprite.style.setProperty('--sprite-time', (scene.spriteSeconds ?? 2) + 's');
    return sprite;
  }
  if (scene.type === 'procedural' || (limited && ['video', 'animated', 'sprite'].includes(scene.type) && !scene.poster)) return null;
  return image(limited && scene.poster ? scene.poster : scene.src, 'archive-media');
}

const fallback = { id:'fallback', name:'Full Tilt HQ', category:'blackout', type:'procedural', transition:'dark', duration:9 };

export function createArchive(root, changed) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let prefs = {}, running = false, pinned = null, current = null, deck, quality, timer, cleanup, standby, revision = 0;
  const limited = () => quality === 'light' || prefs.effects === false || prefs.animate === false || reduced.matches || prefs.motion === false;
  const eligible = () => running && !document.hidden;
  function cancel() {
    revision++;
    clearTimeout(timer);
    standby?.removeAttribute('src');
    standby = null;
  }
  function release() {
    clearTimeout(cleanup);
    for (const video of root.querySelectorAll('video')) stopVideo(video);
    root.replaceChildren();
    current = null;
    changed(null);
  }
  function stopVideo(video) {
    video.onerror = null;
    video.pause();
    video.removeAttribute('src');
    video.replaceChildren();
    video.load();
  }
  function queue() {
    if (!eligible() || pinned || prefs.animate === false || reduced.matches || prefs.motion === false) return;
    const next = deck.next();
    const preload = next?.type === 'image' ? next.src : next?.poster;
    if (preload) standby = image(preload, '');
    timer = setTimeout(() => { standby = null; void show(next); }, 1000 * Math.max(4, current?.duration ?? 9));
  }
  async function show(requested) {
    if (!eligible()) return;
    const job = ++revision;
    let scene = requested ?? fallback;
    const media = visual(scene, limited());
    if (media instanceof HTMLImageElement) {
      let timeout;
      try {
        await Promise.race([media.decode(), new Promise((_, reject) => {
          timeout = setTimeout(() => reject(Error('Archive image timed out')), 2400);
        })]);
      } catch {
        scene = fallback;
      } finally {
        clearTimeout(timeout);
      }
    }
    if (job !== revision || !eligible()) return;
    clearTimeout(cleanup);
    while (root.children.length > 1) removeFrame(root.firstElementChild);
    const before = root.lastElementChild;
    for (const video of before?.querySelectorAll('video') ?? []) video.pause();
    const frame = document.createElement('div');
    frame.className = 'archive-frame';
    frame.dataset.category = scene.category;
    if (scene.contain) frame.dataset.contain = 'true';
    frame.dataset.animation = limited() ? 'none' : scene.animation ?? 'none';
    frame.dataset.transition = limited() ? 'quiet' : scene.transition ?? 'dissolve';
    frame.dataset.effects = limited() ? '' : (scene.effects ?? []).join(' ');
    frame.style.setProperty('--focal', scene.focal ?? '50% 50%');
    frame.style.setProperty('--mobile-focal', scene.mobile ?? scene.focal ?? '50% 45%');
    if (scene !== fallback) {
      if (!limited()) for (const layer of scene.background ?? []) frame.append(image(layer.src ?? layer, 'archive-layer background'));
      if (media) frame.append(media);
      if (!limited()) for (const layer of scene.foreground ?? []) frame.append(image(layer.src ?? layer, 'archive-layer foreground'));
    }
    root.append(frame);
    if (media instanceof HTMLVideoElement && scene === requested) {
      media.onerror = () => {
        stopVideo(media);
        if (scene.poster) media.replaceWith(image(scene.poster, 'archive-media'));
        else media.remove();
      };
      void media.play().catch(() => {
        if (!document.hidden && media.isConnected && scene.poster) {
          stopVideo(media);
          media.replaceWith(image(scene.poster, 'archive-media'));
        }
      });
    }
    cleanup = setTimeout(() => removeFrame(before), 1050);
    current = scene;
    changed(scene);
    queue();
  }
  function removeFrame(frame) {
    if (!frame) return;
    for (const video of frame.querySelectorAll('video')) stopVideo(video);
    frame.remove();
  }
  function configure(next) {
    const newQuality = next.quality === 'auto' || !next.quality
      ? navigator.connection?.saveData || (navigator.deviceMemory ?? 8) <= 2 ? 'light' : 'full' : next.quality;
    if (!deck || quality !== newQuality) {
      quality = newQuality;
      deck = shuffleArchive(eligibleScenes(scenes, quality));
    }
    const previous = prefs;
    prefs = next;
    root.dataset.grain = String(prefs.grain !== false && prefs.effects !== false && quality !== 'light');
    root.dataset.distortion = String(prefs.distortion ?? 'subtle');
    if (running && previous !== next) {
      cancel();
      if (current) void show(pinned ?? current);
      else void show(pinned ?? deck.next({ opening: true }));
    }
  }
  function activate(next, scene = null) {
    if (running === next && pinned?.id === scene?.id) return;
    running = next;
    pinned = scene;
    cancel();
    if (!next) release();
    else void show(pinned ?? deck.next({ opening: !current }));
  }
  document.addEventListener('visibilitychange', () => {
    if (!running) return;
    cancel();
    root.dataset.paused = String(document.hidden);
    if (document.hidden) {
      for (const video of root.querySelectorAll('video')) video.pause();
    } else if (current) {
      for (const video of root.lastElementChild?.querySelectorAll('video') ?? []) {
        if (!video.ended) void video.play().catch(() => {});
      }
      queue();
    } else void show(pinned ?? deck.next({ opening: true }));
  });
  reduced.addEventListener('change', () => {
    if (eligible() && current) {
      cancel();
      void show(current);
    }
  });
  return { activate, configure, get quality() { return quality; } };
}
