import { loadHeadquarters } from './headquarters-scene.js';
import { makeBoard } from '../server/board.js';
import { EXPANDED_MAP } from '../server/maps.js';
import { BoardCamera, projection } from '../public/board-camera.js';
import { BoardLighting } from '../public/board-lighting.js';
import { boardEdges, drawBoardHighlights } from '../public/board-scene.js';
import { APPROVALS, parsePreset, presentationSettings } from '../public/fx/registry.js';
import { PreviewFrameBudget } from '../public/fx/frame-budget.js';
import { el } from '../public/ui.js';
import { objectStates } from './fx/objects.js';

const dom = id => document.getElementById(id);
let canvas = dom('view');
const graph = makeBoard(EXPANDED_MAP);
const map = graph.publicMap;
const edges = boardEdges(map);
const lighting = new BoardLighting(map, edges);
const camera = new BoardCamera(map);
const session = new AbortController();
const frameBudget = new PreviewFrameBudget();
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const room = [18.5, 16.5];
const corridor = [4.5, 10.5];
const lightingZones = [...graph.spotlight.WEST];
const powered = {
  quadrants: { NW: true, NE: true, SW: true, SE: true },
  rooms: Object.fromEntries(Object.keys(map.rooms).map(id => [id, { percent: 100 }])),
};
const controls = {
  speed: ['Playback speed', .1, 3, .05], scale: ['Scale', .1, 4, .05],
  x: ['Offset X', -5, 5, .05], y: ['Height', -.5, 4, .025], z: ['Offset Z', -5, 5, .05],
  rotation: ['Rotation', -180, 180, 1], opacity: ['Opacity', 0, 1, .01],
  intensity: ['Intensity', 0, 3, .05], density: ['Particle density', 0, 2, .05],
  emission: ['Emission rate', .25, 3, .05], duration: ['Duration scale', .25, 3, .05],
  radius: ['Light radius', .25, 6, .05], volume: ['Clip volume', 0, 1, .01],
  distance: ['Audio distance', .4, 12, .1], fade: ['Animation blend', 0, 1, .01],
};
const measures = {
  fps: 'FPS', frame: 'Frame time', cpu: 'Render CPU', resolution: 'Resolution', calls: 'Draw calls', triangles: 'Triangles', particles: 'Particles',
  lights: 'Lights', animations: 'Animations', audio: 'Audio', textures: 'FX textures', instances: 'Instances',
};
const metricValues = {};
for (const [key, label] of Object.entries(measures)) {
  const value = el('dd', {}, '—');
  metricValues[key] = value;
  dom('metrics').append(el('div', {}, el('dt', {}, label), value));
}

let renderer, presentation, asset, preset, review = {};
let clock = 0, playing = false, lastTick = 0, lastFrame = 0, frameId = 0, lightStamp;
let generation = 0, frames = 0, measuredAt = 0, durationTotal = 0;
let lastPerformance = { fps: '—', frame: '—', cpu: '—' };
let halted = false;
const feedback = message => { dom('feedback').textContent = message; };
const selectedTrack = () => dom('track').value;
const chosenTuning = () => selectedTrack() === '' ? preset.settings :
  (preset.tracks[selectedTrack()] ??= { enabled: true, settings: presentationSettings() }).settings;
const duration = () => Math.max(.001, (asset?.duration ?? 1) * (preset?.settings.duration ?? 1));
const displayName = item => item.id === 'p10.sam_burn_container' ? 'Sam — The Firestarter' :
  item.name.charAt(0).toUpperCase() + item.name.slice(1);
const option = (key, label = key) => el('option', { value: key }, label);

function fillSelect(id, choices, selected) {
  dom(id).replaceChildren(...choices.map(value => Array.isArray(value) ? option(...value) : option(value)));
  if (selected != null) dom(id).value = selected;
}

function saveReview() {
  review[asset.id] = preset;
  try { localStorage.setItem('fthq-fx-drafts-v1', JSON.stringify(review)); } catch { /* export remains available */ }
}

function tuner() {
  const activeTrack = selectedTrack() === '' ? null : asset.tracks?.[Number(selectedTrack())];
  dom('track-time-field').hidden = !activeTrack;
  dom('track-enabled-field').hidden = !activeTrack;
  const settings = chosenTuning();
  if (activeTrack) {
    dom('track-enabled').checked = preset.tracks[selectedTrack()].enabled;
    dom('track-time').value = preset.tracks[selectedTrack()].time ?? activeTrack.time;
    dom('track-time').max = asset.duration - .001;
  }
  const color = el('input', { type: 'color', value: settings.color });
  color.addEventListener('input', () => updateSetting('color', color.value));
  const blend = el('select', {}, ...['asset', 'normal', 'additive'].map(key => option(key)));
  blend.value = settings.blend;
  blend.addEventListener('change', () => updateSetting('blend', blend.value));
  const orientation = el('select', {}, ...['asset', 'ground', 'billboard', 'world'].map(key => option(key)));
  orientation.value = settings.orientation;
  orientation.addEventListener('change', () => updateSetting('orientation', orientation.value));
  dom('tuning').replaceChildren(...Object.entries(controls).map(([key, [label, min, max, step]]) =>
    range(label, min, max, step, settings[key], value => updateSetting(key, value))),
  el('label', {}, 'Tint', color), el('label', {}, 'Blending', blend), el('label', {}, 'Orientation', orientation));
  const nodes = asset.type === 'sequence' ? ['fx_fire', 'fx_smoke', 'fx_debris', 'fx_head', 'fx_chest', 'equipment_L', 'equipment_R'] :
    asset.nodes ?? [];
  dom('anchor-field').hidden = !nodes.length;
  fillSelect('anchor', [['asset', 'Asset pivot'], ...nodes], settings.anchor);
}

function range(label, min, max, step, initial, onInput) {
  const input = el('input', { type: 'range', min, max, step, value: initial });
  const output = el('output', {}, String(initial));
  input.setAttribute('aria-label', label);
  input.addEventListener('input', () => {
    output.textContent = input.value;
    onInput(input.valueAsNumber);
  });
  return el('label', {}, el('span', {}, label), output, input);
}

function updateSetting(key, value) {
  chosenTuning()[key] = value;
  if (key === 'speed' || key === 'volume' || key === 'distance') restartAudio();
  if (key === 'duration') clock = Math.min(clock, duration());
  saveReview();
  invalidate();
}

function selectedAssets() {
  const category = dom('category').value;
  return [...presentation.registry.values()].filter(item => item.category === category);
}

function selectAsset(id) {
  asset = presentation.registry.get(id);
  if (!asset) return;
  halted = false;
  dom('category').value = asset.category;
  fillSelect('asset', selectedAssets().map(item => [item.id, displayName(item)]), id);
  const saved = review[id] ?? presentation.presets.get(id);
  try { preset = saved && parsePreset(saved, presentation.registry); } catch { preset = null; }
  preset ??= { version: 1, asset: id, approval: asset.approval, settings: presentationSettings(), tracks: {} };
  dom('approval').value = preset.approval;
  dom('asset-state').textContent = preset.approval + ' · Pack ' + String(asset.pack).padStart(2, '0');
  dom('loop').checked = Boolean(asset.loop);
  dom('loose').checked = false;
  dom('emitter').checked = false;
  dom('loose-field').hidden = !asset.frameFiles;
  dom('emitter-field').hidden = asset.type !== 'sprite';
  dom('rig-field').hidden = asset.type !== 'sequence';
  dom('track-field').hidden = asset.type !== 'sequence';
  const trackOptions = (asset.tracks ?? []).map((track, i) => [
    String(i), `${track.time.toFixed(2)}s · ${track.asset?.split('.')[1]?.replaceAll('_', ' ') ?? track.kind.replaceAll('_', ' ')}`,
  ]);
  fillSelect('track', [['', 'Whole asset'], ...trackOptions], '');
  const family = asset.id.slice(4).split('_')[0];
  const states = asset.type === 'sequence' ? [['intact', 'Intact throughout'], ['charred', 'Charred at destruction cue']] : objectStates[family];
  dom('object-state-field').hidden = !states;
  if (states) fillSelect('object-state', states, asset.type === 'sequence' ? 'charred' : asset.id.slice(5 + family.length));
  dom('lighting').value ||= 'room';
  tuner();
  presentation.preload(id);
  seek(0);
  feedback('');
}

function restartAudio() {
  generation++;
  presentation?.audio.clear();
}

function seek(value) {
  clock = Math.min(duration(), Math.max(0, value));
  lastTick = 0;
  restartAudio();
  invalidate();
}

function invalidate() {
  if (!frameId && !session.signal.aborted) frameId = requestAnimationFrame(draw);
}

function environment() {
  const mode = dom('lighting').value;
  const destination = mode === 'corridor' || mode === 'emergency' ? corridor : room;
  const point = [destination[0], .025, destination[1]];
  const power = mode === 'powered' ? powered : null;
  const lit = mode === 'emergency' ? lightingZones : [];
  const stamp = mode + ':A';
  if (lightStamp !== stamp) {
    // Rebuild the field when leaving Blackout even if the power snapshot matches.
    lighting.environmentKey = null;
    lighting.setEnvironment(power, lit);
    lighting.update(destination, [.8, .6], 'A', 0, mode === 'low' || mode === 'dark' || mode === 'emergency'
      ? { kind: 'none', reach: 0 } : { kind: 'lantern', reach: 6 });
    if (mode === 'dark') {
      const dark = lighting.dark.context;
      dark.fillStyle = '#03070b';
      dark.fillRect(0, 0, lighting.columns, lighting.rows);
    }
    lightStamp = stamp;
  }
  return { point, destination, lit, mode };
}

function makeItems(point, site) {
  const previewTime = clock / preset.settings.duration;
  const item = {
    id: asset.id, key: 'preview:' + generation, position: point.slice(), time: previewTime,
    settings: { ...preset.settings, speed: 1 }, timelineSpeed: preset.settings.speed / preset.settings.duration,
    tracks: preset.tracks, playing, loop: dom('loop').checked,
    charred: dom('object-state').value === 'charred', state: dom('object-state').value, showRig: dom('rig').checked,
    loose: dom('loose').checked, reducedMotion, light: asset.pack === 5, spot: /cone|beam|spotlight/.test(asset.id),
    emitter: dom('emitter').checked,
  };
  if (asset.type === 'sprite' && asset.orientation !== 'ground') item.position[1] += .38;
  if (asset.type === 'audio') item.position[0] += preset.settings.distance;
  const items = halted ? [] : [item];
  if (dom('layer').checked) {
    items.push({ id: 'p02.steam', key: 'layer:steam', time: clock, position: [point[0] - 1.2, .16, point[2] - .7],
      settings: { scale: .66, opacity: .56 } },
    { id: 'p03.copper_sparks', key: 'layer:sparks', time: clock % 1, position: [point[0] + 1.4, .45, point[2] - .8],
      settings: { scale: .6, opacity: .75 } });
  }
  if (site === 'emergency') items.push({ id: 'p05.emergency_glow', key: 'room:emergency', position: [point[0] - 1, .65, point[2]],
    light: true, settings: { color: '#ff522e', opacity: .5, scale: .72, intensity: .7 } });
  return items;
}

function draw(now) {
  frameId = 0;
  if (!renderer || !presentation || !asset) return;
  const interval = 1000 / presentation.limits.frameRate;
  if (playing && now - lastFrame < interval - 2) {
    invalidate();
    return;
  }
  const started = performance.now();
  if (playing && lastTick) clock += Math.max(0, now - lastTick) / 1000 * preset.settings.speed;
  lastTick = now;
  if (clock >= duration()) {
    if (dom('loop').checked) {
      clock %= duration();
      restartAudio();
    } else {
      clock = duration();
      playing = false;
    }
  }
  lastFrame = now;
  const { point, destination, lit, mode } = environment();
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const autoResolution = dom('resolution').value === 'auto';
  const qualityScale = autoResolution ? frameBudget.scale : 1;
  const ratio = Math.min(devicePixelRatio || 1, presentation.limits.pixelRatio) * qualityScale;
  const pixelsX = Math.round(width * ratio);
  const pixelsY = Math.round(height * ratio);
  camera.resize(width, height);
  camera.follow(destination, now, true);
  const turning = camera.step(now);
  const game = camera.transform;
  const transform = dom('camera').value === 'inspect'
    ? projection(camera.angle, game.scale * 1.42, destination, width, height) : game;
  renderer.draw(null, transform, [width, height, pixelsX, pixelsY], 'A', lightStamp, mode,
    ink => drawBoardHighlights(ink, lit), {
      subject: destination, cutaway: false,
      presentation: { anchor: [point[0], 1, point[2]], items: makeItems(point, mode),
        ambience: dom('ambience').checked ? mode === 'corridor' ? 'corridor' : 'casino' : null,
        tension: mode === 'emergency' ? .5 : 0 },
    });
  clockControls();
  const cpu = performance.now() - started;
  if (playing && !measuredAt) {
    measuredAt = now;
    frames = 0;
    durationTotal = 0;
  } else if (playing) {
    frames++;
    durationTotal += cpu;
  }
  if ((playing && now - measuredAt > 750 && frames >= 3) || !playing) {
    const { textures, ...numbers } = renderer.metrics();
    if (playing) {
      const frameTime = (now - measuredAt) / frames;
      lastPerformance = { fps: (1000 / frameTime).toFixed(1), frame: frameTime.toFixed(1) + ' ms',
        cpu: (durationTotal / frames).toFixed(1) + ' ms' };
      if (autoResolution) frameBudget.observe(frameTime, presentation.limits.frameRate);
    }
    const metrics = { ...lastPerformance, ...numbers, resolution: `${pixelsX}×${pixelsY}`,
      textures: ((textures ?? 0) / 1048576).toFixed(1) + ' MiB' };
    for (const [key, value] of Object.entries(metrics)) if (metricValues[key]) metricValues[key].textContent = value;
    measuredAt = now;
    frames = 0;
    durationTotal = 0;
  }
  if (playing || turning) invalidate();
}

function clockControls() {
  dom('timeline').max = duration();
  dom('timeline').value = clock;
  dom('clock').textContent = clock.toFixed(2) + ' s';
}

function connectControls() {
  dom('category').onchange = () => selectAsset(selectedAssets()[0].id);
  dom('asset').onchange = () => selectAsset(dom('asset').value);
  dom('approval').onchange = () => {
    preset.approval = dom('approval').value;
    dom('asset-state').textContent = preset.approval + ' · Pack ' + String(asset.pack).padStart(2, '0');
    saveReview();
  };
  dom('track').onchange = tuner;
  dom('track-time').oninput = () => {
    preset.tracks[selectedTrack()].time = Math.max(0, Math.min(asset.duration - .001, dom('track-time').valueAsNumber || 0));
    saveReview();
    invalidate();
  };
  dom('track-enabled').onchange = () => {
    preset.tracks[selectedTrack()].enabled = dom('track-enabled').checked;
    saveReview();
    invalidate();
  };
  dom('anchor').onchange = () => updateSetting('anchor', dom('anchor').value);
  dom('lighting').onchange = invalidate;
  dom('camera').onchange = invalidate;
  dom('object-state').onchange = invalidate;
  dom('rig').onchange = invalidate;
  dom('layer').onchange = invalidate;
  dom('emitter').onchange = invalidate;
  dom('ambience').onchange = invalidate;
  dom('quality').onchange = () => {
    presentation.setTier(dom('quality').value);
    frameBudget.reset();
    measuredAt = 0;
    invalidate();
  };
  dom('resolution').onchange = () => {
    frameBudget.reset();
    measuredAt = 0;
    invalidate();
  };
  dom('loose').onchange = () => {
    presentation.preload(asset.id, dom('loose').checked);
    invalidate();
  };
  dom('play').onclick = () => {
    if (clock >= duration() || halted) seek(0);
    halted = false;
    playing = true;
    lastTick = 0;
    measuredAt = 0;
    lastPerformance = { fps: '—', frame: '—', cpu: '—' };
    invalidate();
  };
  dom('pause').onclick = () => { playing = false; invalidate(); };
  dom('restart').onclick = () => { halted = false; playing = true; measuredAt = 0; seek(0); };
  dom('stop').onclick = () => { halted = true; playing = false; seek(0); };
  dom('timeline').oninput = () => { halted = false; playing = false; seek(dom('timeline').valueAsNumber); };
  for (const [name, sign] of [['back', -1], ['next', 1]]) {
    dom('frame-' + name).onclick = () => {
      halted = false;
      playing = false;
      seek(clock + sign / (asset.fps ?? 30));
    };
  }
  for (const [name, sign] of [['left', -1], ['right', 1]]) {
    dom('rotate-' + name).onclick = () => { camera.turn(sign, performance.now(), reducedMotion); invalidate(); };
  }
  dom('audio').onclick = async () => {
    try {
      if (presentation.audio.ready) await presentation.audio.suspend();
      else await presentation.audio.resume();
      dom('audio').textContent = presentation.audio.ready ? 'Mute audio' : 'Enable audio';
      dom('audio').setAttribute('aria-pressed', presentation.audio.ready);
      restartAudio();
      invalidate();
    } catch (error) { feedback(error.message); }
  };
  dom('mixer').replaceChildren(...Object.entries(presentation.audio.levels).map(([key, number]) =>
    range(key, 0, 1, .01, number, value => presentation.audio.gain(key, value))));
  dom('export').onclick = () => {
    const valid = parsePreset(preset, presentation.registry);
    const url = URL.createObjectURL(new Blob([JSON.stringify(valid, null, 2) + '\n'], { type: 'application/json' }));
    const link = el('a', { href: url, download: valid.asset + '.preset.json' });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    feedback('Preset exported.');
  };
  dom('import').onchange = async () => {
    const input = dom('import');
    try {
      const file = input.files[0];
      if (!file || file.size > 65536) throw new Error('Choose a valid FX Lab preset under 64 KiB.');
      const valid = parsePreset(JSON.parse(await file.text()), presentation.registry);
      review[valid.asset] = valid;
      selectAsset(valid.asset);
      saveReview();
      feedback('Preset loaded for this browser.');
    } catch (error) { feedback(error.message); }
    finally { input.value = ''; }
  };
}

async function start() {
  dom('quality').value = matchMedia('(max-width: 720px)').matches ? 'low' : 'standard';
  const tier = dom('quality').value;
  renderer = await loadHeadquarters(map, edges.filter(edge => edge.side), lighting,
    () => { dom('stage-status').hidden = false; dom('stage-status').textContent = 'WebGL context lost. Reload to reopen the FX Lab.'; },
    session.signal, tier === 'low' ? 'lod1' : 'lod0');
  if (!renderer) throw new Error('This browser could not start the HQ WebGL renderer.');
  renderer.canvas.id = 'view';
  renderer.canvas.setAttribute('aria-label', canvas.getAttribute('aria-label'));
  canvas.replaceWith(renderer.canvas);
  canvas = renderer.canvas;
  presentation = await renderer.enablePresentation({ tier, allowPrototype: true, editing: true, invalidate,
    onError: (path, error) => feedback(`${path} · ${error.message}`) });
  fillSelect('category', [...new Set([...presentation.registry.values()].map(item => item.category))]);
  fillSelect('approval', APPROVALS);
  try { review = JSON.parse(localStorage.getItem('fthq-fx-drafts-v1') ?? '{}') ?? {}; } catch { review = {}; }
  connectControls();
  const fromURL = new URL(location.href).searchParams.get('asset');
  selectAsset(presentation.registry.has(fromURL) ? fromURL : 'p10.sam_burn_container');
  dom('stage-status').hidden = true;
  canvas.dataset.renderer = 'headquarters';
  const resize = new ResizeObserver(invalidate);
  resize.observe(canvas);
  window.addEventListener('pagehide', () => {
    resize.disconnect();
    cancelAnimationFrame(frameId);
    session.abort();
  }, { once: true });
}

start().catch(error => {
  dom('asset-state').textContent = 'Preview unavailable';
  dom('stage-status').textContent = error.message;
  session.abort();
});
