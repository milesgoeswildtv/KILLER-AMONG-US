import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import test from 'node:test';
import { createCache, parsePreset, validateRegistry } from '../public/fx/registry.js';
import { atlasUV, clipFrame, sequenceFrame } from '../public/fx/timeline.js';
import { MatchPresentation } from '../public/fx/match-presentation.js';
import { objectPose } from '../client/fx/objects.js';
import { PreviewFrameBudget } from '../public/fx/frame-budget.js';
import { Effects } from '../client/fx/effects.js';
import { drawBoardHighlights } from '../public/board-scene.js';
import { OrthographicCamera, Scene } from 'three';

test('FX preview raster adapts to sustained load and recovers gradually', () => {
  const budget = new PreviewFrameBudget();
  assert.equal(budget.scale, 1);
  budget.observe(400, 30);
  assert.equal(budget.scale, .72);
  budget.observe(400, 30);
  assert.equal(budget.scale, .5);
  budget.observe(400, 30);
  assert.equal(budget.scale, .5);
  budget.observe(15_000, 30);
  assert.equal(budget.scale, .5);
  for (let i = 0; i < 5; i++) budget.observe(34, 30);
  assert.equal(budget.scale, .5);
  budget.observe(34, 30);
  assert.equal(budget.scale, .6);
  budget.reset();
  assert.equal(budget.scale, 1);
});

test('only the pooled light type used in a frame participates in HQ lighting', () => {
  const scene = new Scene();
  const effects = new Effects(scene, new OrthographicCamera(), () => null, 'standard');
  const visible = () => scene.children.filter(node => node.isLight && node.visible).map(node => node.type);
  assert.deepEqual(visible(), []);
  effects.begin([0, 0, 0]);
  effects.light([0, .5, 0]);
  effects.end();
  assert.deepEqual(visible(), ['PointLight']);
  effects.begin([0, 0, 0]);
  effects.light([0, .5, 0], { target: [1, 0, 0] });
  effects.end();
  assert.deepEqual(visible(), ['SpotLight']);
  effects.begin([0, 0, 0]);
  effects.end();
  assert.deepEqual(visible(), []);
  effects.dispose();
  assert.equal(scene.children.length, 0);
});

test('the board overlay reports when it has tiles to render', () => {
  const fills = [];
  const ink = { fillRect: (...rect) => fills.push(rect), strokeRect() {} };
  assert.equal(drawBoardHighlights(ink, []), false);
  assert.deepEqual(fills, []);
  assert.equal(drawBoardHighlights(ink, ['2,2'], ['3,2']), true);
  assert.equal(fills.length, 2);
  assert.equal(drawBoardHighlights(ink, [], [], ['2,2']), true);
});

const document = JSON.parse(readFileSync(new URL('../public/fx/library/registry.json', import.meta.url)));
const registry = validateRegistry(document);

test('all pack categories and registry references resolve in the shipped library', () => {
  assert.equal(new Set([...registry.values()].map(asset => asset.pack)).size, 12);
  for (const asset of registry.values()) {
    const paths = [asset.file, ...Object.values(asset.sources ?? {}), ...(asset.frameFiles ?? [])].filter(Boolean);
    for (const path of paths) assert.ok(existsSync(new URL('../public' + path, import.meta.url)), path);
  }
  const tampered = structuredClone(document);
  tampered.assets[0].frames[0] = [1000, 1000, 256, 256];
  assert.throws(() => validateRegistry(tampered), /outside atlas/);
  tampered.assets[0].file = '/fx/library/../../secret.png';
  assert.throws(() => validateRegistry(tampered), /path or scale/);
  const duplicated = structuredClone(document);
  duplicated.assets.push(duplicated.assets[0]);
  assert.throws(() => validateRegistry(duplicated), /duplicate/);
});

test('atlas frames use top-left indexing and half-texel inset with clamped and looping playback', () => {
  const fire = registry.get('p01.burn');
  assert.equal(clipFrame(fire, 0), 0);
  assert.equal(clipFrame(fire, .10), 1);
  assert.equal(clipFrame(fire, .8), 0);
  assert.equal(clipFrame(fire, .8, false), 7);
  assert.ok(fire.frameFiles.every(path => path.includes('/frames/')));
  const [u, v, w, h] = atlasUV(fire.size, fire.frames[0]);
  assert.deepEqual([u, v, w, h], [.5 / 1024, 1 - (512 - .5) / 1024, 255 / 1024, 255 / 1024]);
});

test('Sam sequence is seekable, lasts four seconds and requires an authorized charred state for debris and object swap', () => {
  const sequence = registry.get('p10.sam_burn_container');
  const at = (time, settings) => sequenceFrame(sequence, time, registry, settings);
  const activeIds = frame => frame.active.map(track => track.asset);
  assert.ok(activeIds(at(.65)).includes('p12.fire_ignite'));
  assert.ok(activeIds(at(1.23)).includes('p01.burn'));
  assert.equal(at(2.2).object, 'p07.crate_intact');
  assert.ok(!activeIds(at(2.2)).includes('p04.wood'));
  assert.ok(!activeIds(at(2.2)).includes('p12.container_break'));
  assert.equal(at(1.9, { charred: true }).object, 'p07.crate_intact');
  assert.equal(at(2.2, { charred: true }).object, 'p07.crate_charred');
  assert.ok(activeIds(at(2.2, { charred: true })).includes('p04.wood'));
  assert.ok(activeIds(at(2.2)).includes('p02.smoke'));
  assert.deepEqual(at(4, { charred: true }), { object: 'p07.crate_charred', active: [] });
  const index = sequence.tracks.findIndex(track => track.asset === 'p01.burn');
  const preset = parsePreset({ version: 1, asset: sequence.id, approval: 'approved', settings: { scale: 400 },
    tracks: { [index]: { enabled: false, time: .8 } } }, registry);
  assert.equal(preset.settings.scale, 4);
  assert.ok(!activeIds(at(1.5, { tracks: preset.tracks })).includes('p01.burn'));
  assert.throws(() => parsePreset({ ...preset, tracks: { 999: {} } }, registry), /track/);
});

test('object animation derives the open angle from the source model and keeps idle output closed', () => {
  const joint = { quaternion: { x: Math.sin(-.8), w: Math.cos(-.8) } };
  const source = () => ({ getObjectByName: name => name === 'lid_pivot' ? joint : undefined });
  assert.equal(Math.abs(objectPose('p07.crate_intact', 'opened', 0, source).pivot.angle), 0);
  const pose = objectPose('p07.crate_intact', 'opened', .7, source);
  assert.equal(pose.id, 'p07.crate_intact');
  assert.ok(Math.abs(pose.pivot.angle + 1.6) < 1e-8);
  assert.equal(objectPose('p07.crate_intact', 'charred', 5, source).id, 'p07.crate_charred');
});

test('asset cache coalesces concurrent loads, retries failures, and cleans up late resources', async () => {
  const flushed = [];
  let finish;
  const cache = createCache(key => {
    if (key === 'failure') throw new Error('unavailable');
    return new Promise(resolve => { finish = resolve; });
  }, asset => flushed.push(asset));
  await assert.rejects(cache.get('failure'), /unavailable/);
  await assert.rejects(cache.get('failure'), /unavailable/);
  const first = cache.get('ready');
  assert.equal(cache.get('ready'), first);
  await Promise.resolve();
  cache.dispose();
  finish(1);
  await assert.rejects(first, /closed/);
  assert.deepEqual(flushed, [1]);
  await assert.rejects(cache.get('again'), /closed/);
});

const seatView = (overrides = {}, me = {}) => ({
  matchId: 'match', mode: 'lockdown', phase: 'turn', epoch: 4, active: 'me', map: { rooms: {} }, players: [],
  me: { id: 'me', seq: 2, position: '11,2', hp: 2, status: 'healthy', containers: [], ...me }, ...overrides,
});
const ids = frame => frame.items.map(item => item.id);

test('match presentation only derives authorized cues and never generates hidden activity', () => {
  const presenter = new MatchPresentation();
  const point = [10.5, 1.5];
  presenter.update(seatView({}, { containers: [{ id: 'locker', searched: false, tile: '11,2' }] }), 10);
  presenter.update(seatView({ players: [{ id: 'other' }], traps: ['9,12'] },
    { seq: 3, containers: [{ id: 'locker', searched: true, tile: '11,2' }] }), 20);
  assert.deepEqual(ids(presenter.frame(point, null, null, 100)), ['p06.activation', 'p12.container_open']);
  presenter.update(seatView({}, { seq: 1, hp: 1 }), 105);
  assert.deepEqual(ids(presenter.frame(point, null, null, 110)), ['p06.activation', 'p12.container_open']);
  presenter.update(seatView({}, { seq: 3, containers: [{ id: 'locker', searched: true, tile: '11,2' }] }), 120);
  assert.equal(presenter.events.size, 1);
  assert.deepEqual(ids(presenter.frame(point, null, null, 1000)), []);
  const reconnected = new MatchPresentation();
  reconnected.update(seatView({}, { seq: 3, containers: [{ id: 'locker', searched: true, tile: '11,2' }] }), 120);
  assert.deepEqual(ids(reconnected.frame(point, null, null, 125)), []);
});

test('unwitnessed actions, private health and role data from other seats never produce cues', () => {
  const fx = new MatchPresentation();
  const first = seatView({ active: 'other' }, { containers: [{ id: 'locker', searched: false, tile: '11,2' }] });
  const next = seatView({ active: 'other', players: [{ id: 'other', role: 'Killer', hp: 1, trap: '1,1' }] },
    { containers: [{ id: 'locker', searched: true, tile: '11,2' }] });
  fx.update(first, 0);
  fx.update(next, 100);
  assert.deepEqual(ids(fx.frame([10.5, 1.5], null, null, 100)), []);
  fx.update(seatView({ active: 'other', phase: 'reveal' }), 150);
  assert.deepEqual(ids(fx.frame([10.5, 1.5], null, null, 150)), []);
  fx.update(seatView({ active: 'other', phase: 'reveal' }, { seq: 4, hp: 1, status: 'injured' }), 200);
  assert.deepEqual(ids(fx.frame([10.5, 1.5], null, null, 200)), ['p06.damage', 'p12.damage']);
  fx.update(seatView({ phase: 'finished', active: null, epoch: 5 }), 400);
  assert.deepEqual(ids(fx.frame([10.5, 1.5], null, null, 401)), []);
});
