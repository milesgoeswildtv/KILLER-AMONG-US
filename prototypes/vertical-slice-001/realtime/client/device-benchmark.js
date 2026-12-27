import { graphicsOptions, PLAYABLE_30, playable30, renderClock } from './graphics.js';
import { fixture } from '../performance/frame-fixtures.js';
import './device-benchmark.css';

const $ = (id) => document.getElementById(id);
const headquartersStages = [
  ['casino-6', 'Casino · six characters'],
  ['blackout', 'BLACKØUT · flashlight'],
  ['abilities', 'Simultaneous abilities'],
  ['underbelly', 'The Underbelly'],
  ['lockdown', 'LØCKDØWN'],
  ['headquarters', 'HQ traversal'],
];
const vaultOnly = new URLSearchParams(location.search).get('scene') === 'vault';
const stages = vaultOnly ? [
  ['vault-powered', 'Vault · NW powered'],
  ['vault-beam', 'Vault · BLACKØUT with flashlight'],
  ['vault-six', 'Vault · six moving characters'],
] : headquartersStages;
if (vaultOnly) {
  $('description').textContent = 'Keep this screen visible. The test measures NW power, BLACKØUT, and six moving characters in the Vault.';
  $('short').textContent = 'Quick · about 35 sec';
  $('extended').textContent = 'Stability · about 2.5 min';
}
let renderer, report, running = false, cancelled = false;

function metrics(intervals) {
  const sorted = intervals.slice().sort((a, b) => a-b);
  const at = (p) => sorted[Math.max(0, Math.ceil(p*sorted.length)-1)] ?? null;
  const average = (list) => list.reduce((total, value) => total+value, 0)/list.length;
  return { samples: sorted.length, fps: sorted.length ? 1000/average(sorted) : null,
    medianMs: at(.5), p95Ms: at(.95), p99Ms: at(.99),
    onePercentLowFps: sorted.length ? 1000/average(sorted.slice(-Math.ceil(sorted.length*.01))) : null };
}

function row(tag, cells) {
  const tr = document.createElement('tr');
  for (const text of cells) {
    const td = document.createElement(tag);
    td.textContent = text;
    tr.append(td);
  }
  return tr;
}

function showResults() {
  const out = $('results');
  out.replaceChildren();
  if (!report?.stages.length) return;
  const table = document.createElement('table');
  table.append(row('th', ['Scene', 'FPS', 'p95', 'p99', '30 FPS target']));
  for (const scene of report.stages) {
    const fmt = (n, units = '') => Number.isFinite(n) ? n.toFixed(1)+units : '—';
    const outcome=scene.met30===null?'Incomplete':scene.met30?'Met':'Missed';
    table.append(row('td', [scene.label, fmt(scene.fps), fmt(scene.p95Ms, ' ms'), fmt(scene.p99Ms, ' ms'), outcome]));
  }
  out.append(table);
}

async function run(kind) {
  if (running) return;
  running = true; cancelled = false;
  const seconds = kind === 'extended' ? 45 : 8, warmup = 3000;
  const settings = graphicsOptions({ preset: $('quality').value });
  const clock = renderClock();
  report = { date: new Date().toISOString(), workload: 'local graphics fixture', type: kind,
    browser: navigator.userAgent, platform: navigator.userAgentData?.platform ?? navigator.platform,
    browserDevicePixelRatio: devicePixelRatio, logicalCores: navigator.hardwareConcurrency ?? null,
    deviceMemoryGB: navigator.deviceMemory ?? null, viewport: [innerWidth, innerHeight], settings,
    target:PLAYABLE_30, stages: [] };
  $('quality').disabled = true;
  $('short').hidden = $('extended').hidden = $('export').hidden = true;
  $('stop').hidden = $('progress').hidden = false;
  $('status').textContent = 'Preparing the 3D scene…';
  document.body.dataset.running = '';
  showResults();
  try {
    if (!renderer) {
      const module = await import('./render.js');
      renderer = await module.renderer($('bench-world'), { initial: settings,
        onContextChange: (event) => { if (event === 'lost') cancelled = true; } });
    }
    renderer.settings(settings);
    for (const [index, [id, label]] of stages.entries()) {
      if (cancelled) break;
      const state = fixture(id, 6);
      const actors = state(0);
      const requiredRigs = vaultOnly ? (actors.me ? 1 : 0) + actors.actors.length : 0;
      $('status').textContent = `${label} · ${index+1} of ${stages.length}`;
      clock.reset();
      renderer.resetTiming();
      const frames = [], resolutions = new Map();
      const started = performance.now();
      let rendered, frame, measuredFrom;
      do {
        frame = await new Promise(resolve => requestAnimationFrame(resolve));
        const elapsed = clock.next(frame, settings.fps);
        if (elapsed === null || cancelled) continue;
        const age = frame-started;
        const snapshot = state(age/1000);
        rendered = renderer.render(snapshot, null, Math.min(.12, elapsed/1000), Math.min(.5, elapsed/1000));
        if (measuredFrom!==undefined && elapsed>0) {
          frames.push(elapsed);
          const key = `${rendered.width}×${rendered.height}`;
          resolutions.set(key, (resolutions.get(key) ?? 0)+1);
        }
        if (measuredFrom===undefined && age>=warmup && rendered.actorRigs>=requiredRigs) measuredFrom=frame;
        const measuredMs = measuredFrom===undefined ? 0 : frame-measuredFrom;
        $('progress').value = (index + Math.min(1, measuredMs/(seconds*1000)))/stages.length;
      } while (!cancelled && (measuredFrom===undefined ? frame-started<15000 : frame-measuredFrom<seconds*1000));
      const timing=metrics(frames);
      const loaded=rendered?.actorRigs>=requiredRigs;
      const met30=cancelled||!timing.samples||!loaded?null:playable30(timing);
      report.stages.push({id,label,...timing,met30,intervalsMs:frames,resolutions:Object.fromEntries(resolutions),
        render:rendered && {width:rendered.width,height:rendered.height,dpr:rendered.dpr,lod:rendered.modelFile,
          riggedActors:rendered.actorRigs,draws:rendered.calls,triangles:rendered.triangles,lights:rendered.activeLights,
          effects:rendered.effects,api:rendered.api,adapter:rendered.adapter,programs:rendered.programs},
        estimatedResources:renderer.resourceBudget(),measuredJSHeapBytes:performance.memory?.usedJSHeapSize ?? null});
    }
    report.cancelled=cancelled;
    report.met30=report.stages.length===stages.length&&report.stages.every(stage=>stage.met30===true);
    $('status').textContent=cancelled?'Stopped. Partial results are available.':'Benchmark complete. Download the report to share the results.';
  } catch (error) {
    report.error=String(error.message ?? error);
    $('status').textContent='The graphics test could not finish on this device.';
  } finally {
    renderer?.releaseMatch();
    running=false;
    delete document.body.dataset.running;
    $('quality').disabled=false;
    $('stop').hidden=$('progress').hidden=true;
    $('short').hidden=$('extended').hidden=false;
    $('export').hidden=false;
    showResults();
  }
}

try {
  const pref=JSON.parse(localStorage.getItem('lockdown-realtime-display-v1') ?? '{}');
  if (Array.from($('quality').options).some(option=>option.value===pref.quality)) $('quality').value=pref.quality;
} catch {}
$('short').onclick=()=>run('short');
$('extended').onclick=()=>run('extended');
$('stop').onclick=()=>{cancelled=true;};
document.addEventListener('visibilitychange',()=>{if(document.hidden&&running)cancelled=true;});
$('export').onclick=()=>{
  if (!report) return;
  const href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=href;link.download='degen-killers-club-device-benchmark.json';link.click();
  setTimeout(()=>URL.revokeObjectURL(href),1500);
};
